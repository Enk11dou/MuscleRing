"""Cloud-only entry point. Local startup remains unchanged."""
from __future__ import annotations

import base64
import binascii
import hmac
import os
from collections.abc import Mapping
from urllib.parse import urlsplit

import httpx
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .app import create_app


class TrialAccess:
    """A small shared-password gate for invited testers, not a user-account system."""
    def __init__(self, app: ASGIApp, password: str):
        self.app = app
        self.password = password.encode('utf-8')

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        # Only this fixed, non-secret probe bypasses the invitation password.
        if scope['path'] == '/healthz' and scope['method'] in {'GET', 'HEAD'}:
            return await JSONResponse({'ok': True}, headers={'Cache-Control': 'no-store'})(scope, receive, send)
        headers = dict(scope.get('headers', []))
        raw = headers.get(b'authorization', b'')
        user, password = b'', b''
        try:
            scheme, encoded = raw.split(b' ', 1)
            if scheme.lower() == b'basic':
                user, password = base64.b64decode(encoded, validate=True).split(b':', 1)
        except (ValueError, binascii.Error):
            pass
        valid_user = hmac.compare_digest(user, b'musclering')
        valid_password = hmac.compare_digest(password, self.password)
        if not (valid_user and valid_password):
            return await JSONResponse({'detail': '请输入试用访问账号和密码'}, status_code=401,
                headers={'WWW-Authenticate': 'Basic realm="MuscleRing trial", charset="UTF-8"',
                         'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})(scope, receive, send)
        return await self.app(scope, receive, send)


def create_cloud_app(*, settings: Mapping[str, str] | None = None,
                     transport: httpx.AsyncBaseTransport | None = None) -> ASGIApp:
    settings = os.environ if settings is None else settings
    origin = settings.get('MUSCLERING_PUBLIC_ORIGIN', '').strip()
    url = urlsplit(origin)
    if (url.scheme != 'https' or not url.hostname or url.username or url.password
            or url.path not in {'', '/'} or url.query or url.fragment
            or '*' in origin or url.port not in {None, 443}):
        raise ValueError('MUSCLERING_PUBLIC_ORIGIN must be the exact public HTTPS origin')
    origin = f'https://{url.netloc}'
    public_access = settings.get('MUSCLERING_PUBLIC_ACCESS', 'false') == 'true'
    password = settings.get('MUSCLERING_TRIAL_PASSWORD', '')
    if not public_access and (len(password) < 16 or password.strip() != password):
        raise ValueError('MUSCLERING_TRIAL_PASSWORD must contain at least 16 characters')
    app = create_app(key=settings.get('DEEPSEEK_API_KEY', ''),
        model=settings.get('DEEPSEEK_MODEL', 'deepseek-flash'), transport=transport,
        allowed_hosts=[url.hostname, '127.0.0.1', 'localhost'], allowed_origins={origin}, allow_setup=False, browser_debug=True, workout_agent=True)
    if public_access:
        # Keep the same fixed health probe without enabling setup or exposing secrets.
        async def public_app(scope: Scope, receive: Receive, send: Send):
            if scope['type'] == 'http' and scope['path'] == '/healthz' and scope['method'] in {'GET', 'HEAD'}:
                return await JSONResponse({'ok': True}, headers={'Cache-Control': 'no-store'})(scope, receive, send)
            return await app(scope, receive, send)
        return public_app
    return TrialAccess(app, password)
