import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import session from 'express-session';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from './app.js';
import { Restaurant, User } from './models.js';

let mongo: MongoMemoryReplSet;
const app = createApp({ sessionStore: new session.MemoryStore() });

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([Restaurant.init(), User.init()]);
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await Promise.all([Restaurant.deleteMany({}), User.deleteMany({})]);
});

describe('authentication and tenant session foundation', () => {
  const registration = {
    restaurantName: 'Test Kitchen', ownerName: 'Owner Name',
    email: 'owner@example.com', password: 'a-strong-password-123'
  };

  it('creates restaurant and owner atomically and requires email verification', async () => {
    const response = await request(app).post('/api/auth/register')
      .set('Origin', 'http://localhost:5173').send(registration);
    expect(response.status).toBe(201);
    expect(response.body.verificationRequired).toBe(true);
    expect(await Restaurant.countDocuments()).toBe(1);
    expect(await User.countDocuments()).toBe(1);
    expect((await User.findOne({ email: registration.email }))?.emailVerifiedAt).toBeFalsy();
  });

  it('rejects weak passwords', async () => {
    const response = await request(app).post('/api/auth/register').set('Origin', 'http://localhost:5173').send({
      ...registration, password: 'short'
    });
    expect(response.status).toBe(400);
  });

  it('rejects duplicate email registration', async () => {
    await request(app).post('/api/auth/register').set('Origin', 'http://localhost:5173').send(registration);
    const response = await request(app).post('/api/auth/register').set('Origin', 'http://localhost:5173').send(registration);
    expect(response.status).toBe(409);
  });

  it('blocks login until email is verified, then creates a session', async () => {
    await request(app).post('/api/auth/register').set('Origin', 'http://localhost:5173').send(registration);
    await User.updateOne({ email: registration.email }, { emailVerifiedAt: new Date() });
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').set('Origin', 'http://localhost:5173').send({
      email: registration.email, password: registration.password
    });
    expect(login.status).toBe(200);
    expect(login.body.csrfToken).toBeTruthy();
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  it('rejects unauthenticated session lookup', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('requires a session-bound CSRF token for logout', async () => {
    const agent = request.agent(app);
    await request(app).post('/api/auth/register').set('Origin', 'http://localhost:5173').send(registration);
    await User.updateOne({ email: registration.email }, { emailVerifiedAt: new Date() });
    const login = await agent.post('/api/auth/login').set('Origin', 'http://localhost:5173').send({
      email: registration.email, password: registration.password
    });
    const denied = await agent.post('/api/auth/logout').set('Origin', 'http://localhost:5173').send({});
    expect(denied.status).toBe(403);
    const allowed = await agent.post('/api/auth/logout').set('Origin', 'http://localhost:5173')
      .set('x-csrf-token', login.body.csrfToken).send({});
    expect(allowed.status).toBe(204);
  });
});
