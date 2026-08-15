'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

// Point the app at a throwaway database before it is required — server.js
// opens the file at module load time.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'todolist-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');

const app = require('../server');
const { db } = app;

afterAll(() => {
    // Close SQLite before unlinking — Windows will not remove an open file.
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /health', () => {
    it('reports ok with the database path', async () => {
        const res = await request(app).get('/health').expect(200);

        expect(res.body.status).toBe('ok');
        expect(res.body.db).toBe(process.env.DB_PATH);
        expect(typeof res.body.uptime).toBe('number');
    });
});

describe('/api/tasks', () => {
    it('seeds a starter board on first boot', async () => {
        const res = await request(app).get('/api/tasks').expect(200);

        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBeGreaterThanOrEqual(3);
        expect(res.body[0]).toHaveProperty('status');
    });

    it('returns tasks ordered todo → in-progress → done', async () => {
        const res = await request(app).get('/api/tasks').expect(200);
        const rank = { todo: 0, 'in-progress': 1, done: 2 };
        const ranks = res.body.map((task) => rank[task.status]);

        expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    });

    it('creates a task with text and description', async () => {
        const res = await request(app)
            .post('/api/tasks')
            .send({ text: 'Ship the pipeline', description: 'end to end' })
            .expect(201);

        expect(res.body).toMatchObject({
            text: 'Ship the pipeline',
            description: 'end to end',
            status: 'todo',
        });
        expect(res.body.id).toEqual(expect.any(Number));
    });

    it('defaults description to an empty string', async () => {
        const res = await request(app)
            .post('/api/tasks')
            .send({ text: 'No description' })
            .expect(201);

        expect(res.body.description).toBe('');
    });

    it('rejects a task with no text', async () => {
        const res = await request(app).post('/api/tasks').send({}).expect(400);

        expect(res.body).toHaveProperty('error');
    });

    it('rejects a task whose text is only whitespace', async () => {
        await request(app).post('/api/tasks').send({ text: '   ' }).expect(400);
    });

    it('rejects a task created with an unknown status', async () => {
        await request(app)
            .post('/api/tasks')
            .send({ text: 'Bad status', status: 'archived' })
            .expect(400);
    });

    it('accepts a task created directly in the done column', async () => {
        const res = await request(app)
            .post('/api/tasks')
            .send({ text: 'Already finished', status: 'done' })
            .expect(201);

        expect(res.body.status).toBe('done');
    });

    it('ignores a non-string description', async () => {
        const res = await request(app)
            .post('/api/tasks')
            .send({ text: 'Odd description', description: { nope: true } })
            .expect(201);

        expect(res.body.description).toBe('');
    });

    it('moves a task across the board', async () => {
        const created = await request(app)
            .post('/api/tasks')
            .send({ text: 'Move me' })
            .expect(201);

        const moved = await request(app)
            .patch(`/api/tasks/${created.body.id}/status`)
            .send({ status: 'in-progress' })
            .expect(200);

        expect(moved.body.status).toBe('in-progress');
        expect(moved.body.id).toBe(created.body.id);
    });

    it('rejects an unknown status', async () => {
        const created = await request(app)
            .post('/api/tasks')
            .send({ text: 'Bad status target' })
            .expect(201);

        await request(app)
            .patch(`/api/tasks/${created.body.id}/status`)
            .send({ status: 'archived' })
            .expect(400);
    });

    it('returns 404 when moving a task that does not exist', async () => {
        await request(app)
            .patch('/api/tasks/999999/status')
            .send({ status: 'done' })
            .expect(404);
    });

    it('deletes a task', async () => {
        const created = await request(app)
            .post('/api/tasks')
            .send({ text: 'Delete me' })
            .expect(201);

        await request(app).delete(`/api/tasks/${created.body.id}`).expect(204);

        const list = await request(app).get('/api/tasks').expect(200);
        expect(list.body.find((t) => t.id === created.body.id)).toBeUndefined();
    });

    it('returns 404 when deleting a task that does not exist', async () => {
        await request(app).delete('/api/tasks/999999').expect(404);
    });
});

describe('/api/todos (legacy view)', () => {
    it('exposes tasks as todos with a boolean done flag', async () => {
        const res = await request(app).get('/api/todos').expect(200);

        expect(Array.isArray(res.body)).toBe(true);
        expect(typeof res.body[0].done).toBe('boolean');
    });

    it('creates a todo', async () => {
        const res = await request(app)
            .post('/api/todos')
            .send({ text: 'Legacy create' })
            .expect(201);

        expect(res.body).toMatchObject({ text: 'Legacy create', done: false });
    });

    it('creates a todo that is already done', async () => {
        const res = await request(app)
            .post('/api/todos')
            .send({ text: 'Born done', done: true })
            .expect(201);

        expect(res.body.done).toBe(true);
    });

    it('rejects a todo with no text', async () => {
        await request(app).post('/api/todos').send({}).expect(400);
    });

    it('toggles a todo back and forth', async () => {
        const created = await request(app)
            .post('/api/todos')
            .send({ text: 'Toggle me' })
            .expect(201);

        const on = await request(app)
            .patch(`/api/todos/${created.body.id}/toggle`)
            .expect(200);
        expect(on.body.done).toBe(true);

        const off = await request(app)
            .patch(`/api/todos/${created.body.id}/toggle`)
            .expect(200);
        expect(off.body.done).toBe(false);
    });

    it('returns 404 when toggling a todo that does not exist', async () => {
        await request(app).patch('/api/todos/999999/toggle').expect(404);
    });

    it('deletes a todo', async () => {
        const created = await request(app)
            .post('/api/todos')
            .send({ text: 'Legacy delete' })
            .expect(201);

        await request(app).delete(`/api/todos/${created.body.id}`).expect(204);
    });

    it('returns 404 when deleting a todo that does not exist', async () => {
        await request(app).delete('/api/todos/999999').expect(404);
    });
});

describe('GET /metrics', () => {
    it('exposes http_requests_total in Prometheus text format', async () => {
        // Generate at least one request so the counter is non-empty.
        await request(app).get('/api/tasks').expect(200);

        const res = await request(app).get('/metrics').expect(200);

        expect(res.headers['content-type']).toMatch(/text\/plain/);
        expect(res.text).toContain('http_requests_total');
        // The canary AnalysisTemplate filters on these labels; if they are
        // renamed the rollout query silently matches nothing.
        expect(res.text).toMatch(/http_requests_total\{[^}]*status="200"/);
        expect(res.text).toMatch(/app="todolist-backend"/);
    });

    it('exposes request latency histogram and default process metrics', async () => {
        const res = await request(app).get('/metrics').expect(200);

        expect(res.text).toContain('http_request_duration_seconds');
        expect(res.text).toContain('process_cpu_user_seconds_total');
    });

    it('counts 5xx responses so error-rate analysis can see them', async () => {
        const prepare = jest.spyOn(db, 'prepare').mockImplementation(() => {
            throw new Error('database is locked');
        });
        jest.spyOn(console, 'error').mockImplementation(() => {});

        await request(app).get('/api/tasks').expect(500);

        prepare.mockRestore();
        console.error.mockRestore();

        const res = await request(app).get('/metrics').expect(200);
        expect(res.text).toMatch(/http_requests_total\{[^}]*status="500"/);
    });
});

describe('unmatched routes', () => {
    it('returns a 404 json body', async () => {
        const res = await request(app).get('/does-not-exist').expect(404);

        expect(res.body).toEqual({ error: 'Not found' });
    });
});

describe('database failures', () => {
    // Every route wraps its query in try/catch and answers 500. Forcing a
    // driver error is the only way to reach those branches; `prepare` is
    // stubbed so the failure happens inside the handler, not at import time.
    let prepare;

    beforeEach(() => {
        prepare = jest.spyOn(db, 'prepare').mockImplementation(() => {
            throw new Error('database is locked');
        });
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        prepare.mockRestore();
        console.error.mockRestore();
    });

    it.each([
        ['get', '/api/tasks', 'Failed to fetch tasks'],
        ['get', '/api/todos', 'Failed to fetch todos'],
    ])('%s %s answers 500', async (method, route, message) => {
        const res = await request(app)[method](route).expect(500);
        expect(res.body).toEqual({ error: message });
    });

    it('POST /api/tasks answers 500', async () => {
        const res = await request(app)
            .post('/api/tasks')
            .send({ text: 'boom' })
            .expect(500);
        expect(res.body).toEqual({ error: 'Failed to create task' });
    });

    it('POST /api/todos answers 500', async () => {
        const res = await request(app)
            .post('/api/todos')
            .send({ text: 'boom' })
            .expect(500);
        expect(res.body).toEqual({ error: 'Failed to create todo' });
    });

    it('PATCH /api/tasks/:id/status answers 500', async () => {
        const res = await request(app)
            .patch('/api/tasks/1/status')
            .send({ status: 'done' })
            .expect(500);
        expect(res.body).toEqual({ error: 'Failed to update task' });
    });

    it('PATCH /api/todos/:id/toggle answers 500', async () => {
        const res = await request(app)
            .patch('/api/todos/1/toggle')
            .expect(500);
        expect(res.body).toEqual({ error: 'Failed to toggle todo' });
    });

    it('DELETE /api/tasks/:id answers 500', async () => {
        const res = await request(app).delete('/api/tasks/1').expect(500);
        expect(res.body).toEqual({ error: 'Failed to delete task' });
    });

    it('DELETE /api/todos/:id answers 500', async () => {
        const res = await request(app).delete('/api/todos/1').expect(500);
        expect(res.body).toEqual({ error: 'Failed to delete todo' });
    });
});
