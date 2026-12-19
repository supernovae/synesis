# Synesis Relay: OpenAI Compatibility and Value-Add Architecture (Python — retired)

The Python Relay runtime has been removed. OpenAI compatibility for the TypeScript runtime is covered in [`base/relay-ts/README.md`](../../base/relay-ts/README.md); use that README plus `base/relay-ts/tests/` for `/v1` contract behavior. That README includes a short **“OpenAI and Claude: model reasoning (thinking)”** section (streaming `reasoning_content`, non-stream `message.reasoning_content`, and how this differs from Anthropic `thinking` blocks on `POST /v1/messages`).

For the active TypeScript Relay implementation, see [`base/relay-ts/`](../../base/relay-ts/).
