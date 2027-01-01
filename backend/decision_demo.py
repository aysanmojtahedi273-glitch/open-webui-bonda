"""Opt-in synthetic decision provider for the isolated Open WebUI demo only."""
import json
import os
import threading
import time
import uuid
from contextlib import asynccontextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import uvicorn

MODEL = 'decision-demo'
GUEST = 'guest@example.org'
PROMPTS = [
    {'title': ['Project funding', 'Compare Atlas and Nova'], 'content': '[Decision] Which project should we fund first?'},
    {'title': ['What if?', 'Prioritize business value'], 'content': '[Decision] What if value matters more than speed?'},
    {'title': ['Supplier selection', 'Review three bids'], 'content': '[Decision] Compare the three suppliers and show the evidence.'},
]


def criterion(name, weight, facts):
    return dict(name=name, weight=weight, cells=[
        dict(score=score, basis=basis, assumption=True) for score, basis in facts
    ])


def response(prompt):
    text = prompt.casefold()
    if any(word in text for word in ['supplier', 'vendor', 'تامین', 'تأمین‌کننده']):
        card = dict(question='Which supplier should we shortlist?', options=['Cedar', 'Maple', 'Pine'], criteria=[
            criterion('Quality', 50, [(n, f'Inspection Q-{i}: {n} accepted out of 100 samples.') for i, n in enumerate([98, 85, 93], 1)]),
            criterion('Affordability', 30, [(100-n, f'Bid B-{i}: {n}k USD. Score = 100 − cost in thousands.') for i, n in enumerate([65, 35, 50], 1)]),
            criterion('Delivery', 20, [(100-5*n, f'Quote D-{i}: {n} days. Score = 100 − 5 × days.') for i, n in enumerate([4, 8, 5], 1)])])
        intro = 'Cedar has the best inspection record. Maple costs less. Inspect a cell before selecting a supplier.'
    elif any(word in text for word in ['project', 'atlas', 'nova', 'speed', 'value', 'پروژه', 'ارزش', 'سرعت', '[decision]']):
        value = 'value' in text or 'ارزش' in text
        card = dict(question='Which project should we fund?', options=['Atlas', 'Nova'], criteria=[
            criterion('Speed', 20 if value else 70, [(100-5*n, f'Schedule P-{i}: {n} weeks of a 20-week limit. Score = 100 − 5 × weeks.') for i, n in enumerate([2, 10], 1)]),
            criterion('Value', 80 if value else 30, [(n, f'Panel V-{i}: {n} of 100 value points. Direct rating.') for i, n in enumerate([60, 95], 1)])])
        intro = ('Only priorities changed: speed 70 → 20, value 30 → 80. Nova now leads. The inputs stayed fixed.' if value else
                 'Atlas launches sooner. Nova has higher long-term value. Select a score to check the source or try the follow-up “Prioritize value”.')
    else:
        return '**Synthetic demo · No live model**\n\nTry “Compare projects”, “Prioritize value” or “Compare suppliers”.'
    return '**Synthetic demo · No live model**\n\n' + intro + '\n\n```decision\n' + json.dumps(card, ensure_ascii=False) + '\n```'


class Provider(BaseHTTPRequestHandler):
    def send(self, body, mime='application/json'):
        raw = (body if isinstance(body, str) else json.dumps(body)).encode()
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self.send({'object': 'list', 'data': [{'id': MODEL, 'object': 'model', 'owned_by': 'demo'}]})

    def do_POST(self):
        size = int(self.headers.get('Content-Length', '0'))
        if not 0 < size < 512000:
            return self.send_error(413)
        request = json.loads(self.rfile.read(size))
        prompt = str(next((m.get('content') for m in reversed(request['messages']) if m['role'] == 'user'), ''))
        answer = response(prompt)
        base = dict(id='chatcmpl-' + uuid.uuid4().hex, created=int(time.time()), model=MODEL)
        if request.get('stream'):
            def event(delta, finish=None):
                chunk = dict(base, object='chat.completion.chunk', choices=[dict(index=0, delta=delta, finish_reason=finish)])
                return 'data: ' + json.dumps(chunk) + '\n\n'
            self.send(event({'role': 'assistant', 'content': answer}) + event({}, 'stop') + 'data: [DONE]\n\n', 'text/event-stream')
        else:
            self.send(dict(base, object='chat.completion', choices=[dict(index=0, message=dict(role='assistant', content=answer), finish_reason='stop')]))


def main():
    password = os.environ['DEMO_GUEST_PASSWORD']
    if len(password) < 16 or not os.environ.get('WEBUI_ADMIN_PASSWORD') or not os.environ.get('WEBUI_SECRET_KEY'):
        raise RuntimeError('Missing demo secrets')
    provider = ThreadingHTTPServer(('127.0.0.1', 0), Provider)
    endpoint = 'http://127.0.0.1:%d/v1' % provider.server_port
    os.environ.update(WEBUI_AUTH='true', ENABLE_SIGNUP='false', WEBUI_ADMIN_EMAIL='owner@example.org',
        ENABLE_OLLAMA_API='false', OPENAI_API_BASE_URL=endpoint, OPENAI_API_BASE_URLS=endpoint,
        OPENAI_API_KEY='demo', OPENAI_API_KEYS='demo', ENABLE_OPENAI_API='true', DEFAULT_MODELS=MODEL,
        DEFAULT_PROMPT_SUGGESTIONS=json.dumps(PROMPTS), ENABLE_PERSISTENT_CONFIG='false',
        ENABLE_TITLE_GENERATION='false', ENABLE_TAGS_GENERATION='false', ENABLE_FOLLOW_UP_GENERATION='false',
        ENABLE_VERSION_UPDATE_CHECK='false', OFFLINE_MODE='true', HF_HUB_OFFLINE='1',
        ENABLE_DIRECT_CONNECTIONS='false', ENABLE_WEB_SEARCH='false', ENABLE_CODE_EXECUTION='false',
        RAG_EMBEDDING_ENGINE='openai', EMBEDDING_ENGINE='openai', SAFE_MODE='true',
        NO_PROXY='127.0.0.1,localhost', no_proxy='127.0.0.1,localhost')
    if os.getenv('RENDER_EXTERNAL_URL'):
        os.environ['CORS_ALLOW_ORIGIN'] = os.environ['RENDER_EXTERNAL_URL']
    from open_webui.main import app
    from open_webui.utils.auth import Auths, Users, get_password_hash
    from open_webui.models.models import Models, ModelForm
    original = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(application):
        async with original(application):
            owner = await Users.get_user_by_email('owner@example.org')
            if not owner or owner.role != 'admin':
                raise RuntimeError('Demo requires a separate database and owner')
            guest = await Users.get_user_by_email(GUEST)
            if not guest:
                guest = await Auths.insert_new_auth(email=GUEST, password=await get_password_hash(password), name='Demo Guest', role='user')
            if not guest or guest.role != 'user':
                raise RuntimeError('Missing unprivileged guest')
            if not await Models.get_model_by_id(MODEL):
                await Models.insert_new_model(ModelForm(
                    id=MODEL, name='Decision Demo', meta={}, params={},
                    access_grants=[dict(principal_type='user', principal_id=guest.id, permission='read')]
                ), owner.id)
            yield

    app.router.lifespan_context = lifespan
    threading.Thread(target=provider.serve_forever, daemon=True).start()
    uvicorn.run(app, host=os.getenv('DEMO_HOST','127.0.0.1'), port=int(os.getenv('PORT','8080')))


if __name__ == '__main__':
    main()
