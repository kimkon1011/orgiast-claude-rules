"""Langflow Custom Component: Browser Use Agent

Integrates browser-use (stealth browser automation) as a Langflow component.
Requires langflow >= 1.14 and browser-use >= 1.0.

Usage in Langflow:
    1. Configure Custom Components directory in Langflow settings
    2. Place this file there (or symlink)
    3. The "Browser Use Agent" node appears in the palette
    4. Connect inputs: task string, LLM config
    5. Output is Data(message=...) with structured JSON in text

Design (X-0106): In-process Langflow integration pattern A.
"""
from __future__ import annotations

import json
import os
from typing import Any

try:
    from langflow.custom import Component
    from langflow.io import (
        BoolInput,
        IntInput,
        MessageTextInput,
        Output,
        SecretStrInput,
        StrInput,
    )
    from langflow.schema import Data, Message
    from langflow.schema.message import Message

    LANGFLOW_AVAILABLE = True
except ImportError:
    LANGFLOW_AVAILABLE = False
    # Placeholder for static analysis / syntax checks
    Component = object  # type: ignore


class BrowserUseAgentComponent(Component if LANGFLOW_AVAILABLE else object):  # type: ignore
    """Langflow component wrapping browser_use.Agent for web automation."""

    display_name = "Browser Use Agent"
    description = "Automate browser tasks via natural language instructions (browser-use)."
    icon = "🌐"
    name = "BrowserUseAgent"

    if LANGFLOW_AVAILABLE:
        inputs = [
            MessageTextInput(
                name="task",
                display_name="Task",
                info="Natural language instruction for the browser agent (e.g. 'Open example.com and get the title')",
                placeholder="Open example.com and tell me the page title",
                required=True,
            ),
            StrInput(
                name="model_name",
                display_name="Model Name",
                info="LLM model for the agent (OpenAI-compatible format: openai/gpt-4o, openai/deepseek-v4-flash, etc.)",
                value="openai/deepseek-v4-flash",
                required=True,
            ),
            SecretStrInput(
                name="api_key",
                display_name="API Key",
                info="API key for the LLM provider. Leave empty to use OPENAI_API_KEY env var.",
                required=False,
            ),
            StrInput(
                name="base_url",
                display_name="API Base URL",
                info="OpenAI-compatible API endpoint",
                value="https://openrouter.ai/api/v1",
                required=True,
            ),
            BoolInput(
                name="headless",
                display_name="Headless",
                info="Run browser in headless mode (no GUI window)",
                value=True,
                required=False,
            ),
            IntInput(
                name="max_steps",
                display_name="Max Steps",
                info="Maximum number of browser interaction steps",
                value=20,
                required=False,
            ),
            BoolInput(
                name="use_vision",
                display_name="Use Vision",
                info="Enable vision-based page understanding (requires vision-capable model)",
                value=False,
                required=False,
            ),
        ]

        outputs = [
            Output(
                display_name="Result",
                name="result",
                method="run_agent",
            ),
        ]

    def _get_api_key(self) -> str:
        """Resolve API key from input, env var, or raise."""
        key = (
            getattr(self, "api_key", None)
            or os.environ.get("OPENAI_API_KEY")
            or os.environ.get("OPENROUTER_API_KEY")
        )
        if not key:
            raise ValueError(
                "No API key provided. Set OPENAI_API_KEY env var or pass api_key input."
            )
        return key

    def run_agent(self) -> Data:
        """Execute browser-use agent and return structured result."""
        if not LANGFLOW_AVAILABLE:
            return Data(
                text="Langflow is not installed. Run: pip install langflow",
                error=True,
            )

        try:
            from browser_use import Agent, Browser, BrowserConfig
            from langchain_openai import ChatOpenAI
        except ImportError as e:
            return Data(
                text=f"Missing dependency: {e}. Install: pip install browser-use langchain-openai",
                error=True,
            )

        api_key = self._get_api_key()
        task = str(getattr(self, "task", ""))
        model_name = str(getattr(self, "model_name", "openai/deepseek-v4-flash"))
        base_url = str(getattr(self, "base_url", "https://openrouter.ai/api/v1"))
        headless = bool(getattr(self, "headless", True))
        max_steps = int(getattr(self, "max_steps", 20))
        use_vision = bool(getattr(self, "use_vision", False))

        if not task.strip():
            return Data(text="Task input is empty.", error=True)

        # Configure browser
        browser_config = BrowserConfig(
            headless=headless,
            disable_security=True,
        )
        browser = Browser(config=browser_config)

        # Configure LLM
        llm = ChatOpenAI(
            model=model_name,
            api_key=api_key,
            base_url=base_url,
            temperature=0.1,
        )

        agent = Agent(
            task=task,
            llm=llm,
            browser=browser,
            use_vision=use_vision,
        )

        try:
            history = agent.run(max_steps=max_steps)

            steps = []
            for i, h in enumerate(history.history()):
                steps.append({
                    "step": i + 1,
                    "url": str(getattr(h, "url", "")),
                    "action": str(getattr(h, "action", "")),
                    "success": getattr(h, "success", True),
                })

            final = getattr(history, "final_result", lambda: str(history))
            if callable(final):
                final = final()

            result_data = {
                "status": "success",
                "task": task,
                "steps": len(steps),
                "step_details": steps,
                "final_result": str(final),
            }

            return Data(
                text=str(final),
                data=result_data,
            )

        except Exception as e:
            return Data(
                text=f"Agent execution failed: {e}",
                error=True,
                data={"status": "error", "error": str(e), "task": task},
            )

        finally:
            try:
                browser.close()
            except Exception:
                pass


# ---- Schema test helpers (no langflow required) ----

def validate_inputs_schema() -> list[dict[str, Any]]:
    """Return the component input schema as a JSON-serializable list.
    Works without langflow installed (for testing/validation).
    """
    return [
        {"name": "task", "type": "str", "required": True},
        {"name": "model_name", "type": "str", "default": "openai/deepseek-v4-flash"},
        {"name": "api_key", "type": "secret", "required": False},
        {"name": "base_url", "type": "str", "default": "https://openrouter.ai/api/v1"},
        {"name": "headless", "type": "bool", "default": True},
        {"name": "max_steps", "type": "int", "default": 20},
        {"name": "use_vision", "type": "bool", "default": False},
    ]