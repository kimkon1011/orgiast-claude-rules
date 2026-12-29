#!/usr/bin/env python3
"""Standalone CLI runner for browser-use tasks.
Outputs JSON results compatible with Langflow integration.

Usage:
    export OPENAI_API_KEY="sk-or-..."
    python run_browser_use.py --task "open example.com and get title" [--json] [--dry-run]

Design (X-0106): Langflow out-of-process integration via subprocess/HTTP.
"""
import argparse
import json
import os
import sys
import time


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="browser-use task runner")
    p.add_argument("--task", required=True, help="Natural language task for the browser agent")
    p.add_argument("--model", default="openai/deepseek-v4-flash", help="LLM model name (OpenRouter format)")
    p.add_argument("--endpoint", default="https://openrouter.ai/api/v1", help="OpenAI-compatible API base URL")
    p.add_argument("--api-key", help="API key (env OPENAI_API_KEY or OPENROUTER_API_KEY)")
    p.add_argument("--headless", action="store_true", default=True, help="Run headless Chrome")
    p.add_argument("--max-steps", type=int, default=20, help="Max browser steps")
    p.add_argument("--json", action="store_true", help="Output JSON only")
    p.add_argument("--dry-run", action="store_true", help="Print plan without executing")
    return p.parse_args(argv)


def build_llm_config(args: argparse.Namespace) -> dict:
    """Build the LLM config dict for browser_use."""
    api_key = args.api_key or os.environ.get("OPENAI_API_KEY") or os.environ.get("OPENROUTER_API_KEY")
    if not api_key and not args.dry_run:
        raise ValueError("API key required. Set OPENAI_API_KEY or pass --api-key")
    return {
        "model": args.model,
        "api_key": api_key,
        "base_url": args.endpoint,
        "temperature": 0.1,
    }


def dry_run_output(args: argparse.Namespace) -> dict:
    """Produce dry-run output (no LLM calls)."""
    return {
        "status": "dry_run",
        "task": args.task,
        "model": args.model,
        "endpoint": args.endpoint,
        "headless": args.headless,
        "max_steps": args.max_steps,
        "estimated_cost_usd": "~0.001 (10 steps)",
        "note": "Set --dry-run to remove. Pass --json for machine-readable output.",
    }


def run_task(args: argparse.Namespace) -> dict:
    """Execute browser-use agent and return structured result."""
    llm_config = build_llm_config(args)
    model_kwargs = {
        "model": llm_config["model"],
        "api_key": llm_config["api_key"],
        "base_url": llm_config["base_url"],
        "temperature": llm_config["temperature"],
    }

    from browser_use import Agent, Browser, BrowserConfig
    from langchain_openai import ChatOpenAI

    browser_config = BrowserConfig(
        headless=args.headless,
        disable_security=True,
    )
    browser = Browser(config=browser_config)

    llm = ChatOpenAI(**model_kwargs)
    agent = Agent(
        task=args.task,
        llm=llm,
        browser=browser,
        use_vision=False,  # OpenRouter deepseek-v4-flash: no vision support
    )

    t0 = time.time()
    history = agent.run(max_steps=args.max_steps)
    elapsed = time.time() - t0

    browser.close()

    steps = []
    for i, h in enumerate(history.history()):
        steps.append({
            "step": i + 1,
            "action": str(h.action or ""),
            "url": str(h.url or ""),
            "success": getattr(h, "success", True),
        })

    return {
        "status": "success",
        "task": args.task,
        "model": args.model,
        "steps": len(steps),
        "step_details": steps,
        "elapsed_seconds": round(elapsed, 2),
        "final_result": history.final_result() if hasattr(history, "final_result") else str(history),
    }


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)

    if args.dry_run:
        result = dry_run_output(args)
    else:
        result = run_task(args)

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        status = result["status"]
        print(f"Status: {status}")
        print(f"Task: {result['task']}")
        print(f"Steps: {result.get('steps', 'N/A')}")
        print(f"Time: {result.get('elapsed_seconds', 'N/A')}s")
        if "final_result" in result:
            print(f"Result: {result['final_result'][:200]}")
        if "note" in result:
            print(f"Note: {result['note']}")

    return 0


if __name__ == "__main__":
    sys.exit(main())