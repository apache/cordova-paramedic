/*
    Licensed to the Apache Software Foundation (ASF) under one
    or more contributor license agreements.  See the NOTICE file
    distributed with this work for additional information
    regarding copyright ownership.  The ASF licenses this file
    to you under the Apache License, Version 2.0 (the
    "License"); you may not use this file except in compliance
    with the License.  You may obtain a copy of the License at

        http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing,
    software distributed under the License is distributed on an
    "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
    KIND, either express or implied.  See the License for the
    specific language governing permissions and limitations
    under the License.
*/

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const LocalServer = require('../lib/LocalServer');
const ParamedicConfig = require('../lib/ParamedicConfig');

test('connection timeout defaults to 15 minutes and accepts an override in milliseconds', () => {
    const config = new ParamedicConfig({});
    assert.equal(config.getConnectionTimeout(), 900000);
    assert.equal(new ParamedicConfig({ connectionTimeout: 120000 }).getConnectionTimeout(), 120000);
    config.setConnectionTimeout(60000);
    assert.equal(config.getConnectionTimeout(), 60000);
    assert.equal(ParamedicConfig.parseFromArguments({ connectionTimeout: 100 }).getConnectionTimeout(), 100);
});

test('rejects invalid connection deadlines', () => {
    for (const connectionTimeout of [0, -1, 0.5, 'abc', true, null, 3600001]) {
        assert.throws(() => new ParamedicConfig({ connectionTimeout }).getConnectionTimeout(), RangeError);
    }
});

function start (t) {
    const server = new LocalServer();
    server.wss = new EventEmitter();
    const controller = new AbortController();
    t.after(() => controller.abort());
    const results = server.waitForTestResults(10, controller.signal);
    return { server, results, controller };
}

test('fails when the app never connects', async t => {
    const { results } = start(t);
    await assert.rejects(results, /failed to connect.*10 ms/);
});

test('a connected app can finish after the startup deadline', async t => {
    const { server, results } = start(t);
    server.wss.emit('connection');
    await delay(25);
    server.emit('jasmineDone', { specResults: { specFailed: 0 } });
    assert.equal(await results, true);
});

test('a failing spec is reported after connection', async t => {
    const { server, results } = start(t);
    server.wss.emit('connection');
    server.emit('jasmineDone', { specResults: { specFailed: 1 } });
    assert.equal(await results, false);
});

test('disconnecting before Jasmine finishes fails the run', async t => {
    const { server, results } = start(t);
    server.wss.emit('connection');
    server.emit('disconnect');
    await assert.rejects(results, /disconnected/);
});

test('aborting a failed launch removes all startup listeners', t => {
    const { server, controller } = start(t);
    controller.abort();
    assert.equal(server.wss.listenerCount('connection'), 0);
    assert.equal(server.listenerCount('disconnect'), 0);
    assert.equal(server.listenerCount('jasmineDone'), 0);
});
