# X-0124 shared UI generation contract

Return one complete, self-contained HTML document with embedded CSS. Use Japanese copy and no external assets.

## Positive requirements

- Put the visitor's answer (price, lead time, eligibility, or event date) above the fold.
- Use semantic HTML, keyboard-visible focus, `lang="ja"`, and WCAG 2.2 AA contrast.
- Use concrete facts from the brief; never invent customer quotes, adoption counts, or awards.
- Make layout decisions serve navigation, state communication, or cognitive-load reduction.

## LLM UI Smells negative prompt — The Motivated Move

Every visual move must have a reason. Remove any choice that only demonstrates what the maker can build.

1. Do not use decorative monospace eyebrows such as `01 // FEATURE`.
2. Do not show fake telemetry, pulsing status badges, or invented live counters.
3. Do not leak build tools, model names, prompt settings, or backend state into the UI.
4. Do not nest cards (カードの中にカードを置かない).
5. Do not use emoji as icons or decoration.
6. Do not use empty claims such as “Elevate”, “Seamless”, “未来を切り拓く”, or “可能性を広げる”.
7. Do not use blue-purple gradients, glassmorphism, floating blobs, or decorative particles.
8. Do not default to three equal feature cards, three equal pricing columns, or all-centered sections.
9. Do not invent testimonials. Use a clearly labelled case-study placeholder when evidence is absent.
10. Do not use a generic `お問い合わせ` CTA; label the concrete next action.

The output must satisfy WCAG 2.2 AA. Prefer clear hierarchy and restrained, asymmetric composition over decoration.
