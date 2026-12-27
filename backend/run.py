"""Dev entry point: python run.py (binds 127.0.0.1 by default; use HOST/PORT env).

On Windows the psycopg async driver needs a SelectorEventLoop, so uvicorn's
loop factory is disabled and our policy is used instead.
"""
import asyncio
import os
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

import uvicorn

if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    loop = "none" if sys.platform == "win32" else "auto"
    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        workers=1,
        loop=loop,
        log_level=os.environ.get("LOG_LEVEL", "info"),
    )
