import express from 'express';
import cookieParser from 'cookie-parser';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../models/User.js';
import authRoutes from '../routes/auth.js';
import marketRoutes from '../routes/market.js';

let mongoServer;
let httpServer;
let baseUrl;

beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/auth', authRoutes);
    app.use('/api/market', marketRoutes);
    httpServer = app.listen(0);
    await once(httpServer, 'listening');
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

afterAll(async () => {
    await new Promise((resolve, reject) => {
        httpServer.close(error => error ? reject(error) : resolve());
    });
    await mongoose.disconnect();
    await mongoServer.stop();
});

beforeEach(async () => {
    await User.deleteMany({});
});

describe('registration role permissions', () => {
    it('rejects attempts to register as an admin', async () => {
        const response = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: 'paras',
                email: 'paras@example.com',
                password: 'password',
                role: 'admin'
            })
        });

        expect(response.status).toBe(400);
        expect(await User.countDocuments()).toBe(0);
    });

    it('preserves the selected consumer role on registration', async () => {
        const response = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: 'paras',
                email: 'paras@example.com',
                password: 'password',
                role: 'consumer'
            })
        });

        expect(response.status).toBe(201);
        expect((await response.json()).user).toMatchObject({
            username: 'paras',
            role: 'consumer',
            status: 'pending'
        });
        expect(await User.countDocuments({ username: 'paras', role: 'consumer' })).toBe(1);
    });

    it('prevents admin accounts from placing market orders', async () => {
        const admin = await User.create({
            username: 'admin',
            email: 'admin@example.com',
            password: 'password',
            role: 'admin',
            status: 'approved'
        });
        const token = jwt.sign(
            { id: admin._id },
            process.env.JWT_SECRET || 'super-secret-solar-key'
        );

        const response = await fetch(`${baseUrl}/api/market/orders`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: `jwt=${token}`
            },
            body: JSON.stringify({ type: 'buy', kwh: 1, price: 5 })
        });

        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({
            error: 'Only consumers and prosumers can place orders'
        });
    });
});
