#!/usr/bin/env python
"""browser-use 1.0 試作: 展示会ブース関連のブラウザ自動操作"""

import asyncio
import os

from browser_use import Agent
from browser_use.browser import Browser


async def main():
    # LLM を設定（環境変数 ANTHROPIC_API_KEY が必要）
    api_key = os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not api_key:
        print("ANTHROPIC_API_KEY または OPENAI_API_KEY を環境変数に設定してください。")
        return

    # browser-use v1.0 API: kind='chromium' でローカルブラウザ起動
    browser = Browser(kind='chromium', headless=True)  # headless=False でGUI表示

    agent = Agent(
        task="オージャストの展示会ブース制作サイト (orgiast.jp) を開き、"
             "トップページから「展示会ブース」または「施工実績」に関する"
             "メニューを探し、事例のタイトルを3つ教えてください。",
        browser=browser,
    )

    result = await agent.run()
    print("=== 結果 ===")
    print(result)


if __name__ == "__main__":
    asyncio.run(main())
