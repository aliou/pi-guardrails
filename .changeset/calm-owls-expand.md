---
"@aliou/pi-guardrails": patch
---

- Stop blocking commands that only pass a bare `*`, such as `curl --noproxy '*'`, in folders with a protected file.
- Check globs that include a folder, such as `config/*.json`, against file policies.
