#!/usr/bin/env python3
"""
Dev server for AI Study Sidekick prototype.
- Serves static files from the current directory (port 8765)
- Proxies POST /api/* → LM Studio (bypasses browser CORS restrictions)

Usage:
    python server.py
    LM_STUDIO=http://192.168.18.111:1234 python server.py   # override LM Studio URL
"""
import http.server
import urllib.request
import urllib.error
import json
import os
import sys

LM_STUDIO = os.environ.get('LM_STUDIO', 'http://192.168.18.111:1234')
PORT      = int(os.environ.get('PORT', 8765))


class Handler(http.server.SimpleHTTPRequestHandler):

    def log_message(self, fmt, *args):
        print(fmt % args)

    # ── CORS headers on every response ──────────────────────────────────────
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin',  '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        super().end_headers()

    # Preflight
    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    # POST /api/* → proxy to LM Studio
    def do_POST(self):
        if not self.path.startswith('/api/'):
            self.send_response(404)
            self.end_headers()
            return

        # Strip /api prefix:  /api/v1/chat/completions → /v1/chat/completions
        target = LM_STUDIO + self.path[4:]
        length = int(self.headers.get('Content-Length', 0))
        body   = self.rfile.read(length)

        print(f'  → proxy POST {target}')
        try:
            req = urllib.request.Request(
                target, data=body,
                headers={'Content-Type': 'application/json', 'Accept': 'application/json'},
                method='POST',
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                data        = resp.read()
                status      = resp.status
                content_type = resp.headers.get('Content-Type', 'application/json')

            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.end_headers()
            self.wfile.write(data)

        except urllib.error.HTTPError as ex:
            data = ex.read()
            print(f'  ✗ LM Studio returned HTTP {ex.code}')
            print(f'  body: {data.decode(errors="replace")[:500]}')
            # Wrap in our own error envelope so the browser shows the LM Studio message
            try:
                lm_err = json.loads(data)
                msg = lm_err.get('error', {}).get('message', data.decode(errors='replace'))
            except Exception:
                msg = data.decode(errors='replace')
            wrapped = json.dumps({'error': {'message': f'LM Studio HTTP {ex.code}: {msg}'}}).encode()
            self.send_response(ex.code)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(wrapped)

        except Exception as ex:
            print(f'  ✗ Proxy error: {ex}')
            msg = json.dumps({'error': {'message': str(ex), 'type': type(ex).__name__}}).encode()
            self.send_response(502)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(msg)


if __name__ == '__main__':
    server = http.server.HTTPServer(('', PORT), Handler)
    print(f'Dev server  : http://localhost:{PORT}/prototype.html')
    print(f'LM Studio   : {LM_STUDIO}  (set LM_STUDIO env var to override)')
    print(f'Proxy routes: POST /api/* → {LM_STUDIO}/*')
    print()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
