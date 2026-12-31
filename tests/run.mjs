// Unit tests for the modules that need no GNOME libraries. Run: node tests/run.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { matchScore } from '../ui/fuzzy.js';
import { dedupe, rankResults, limitResults } from '../ui/ranking.js';
import { evaluate, convertUnits, normaliseNumbers } from '../providers/calcEngine.js';
import { terminalArgv } from '../providers/terminal.js';
import { buildFileQuery, escapeSparql, expandPath } from '../providers/fileQuery.js';
import * as timer from '../providers/timerFormat.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('matching prefers names over descriptions', () => {
    assert.ok(matchScore('files', 'Files') > matchScore('fil', 'Files'));
    assert.ok(matchScore('fil', 'Files') > matchScore('fil', 'My Files'));
    assert.ok(matchScore('browser', 'Firefox', 'Web Browser') > 0);
    assert.ok(matchScore('ffx', 'Firefox') > 0);
    assert.ok(matchScore('cafe', 'Café') > 0);
    assert.equal(matchScore('budget', 'Settings', 'Build, debug and get things done today'), 0);
    assert.equal(matchScore('zip fire', 'Firefox', 'Web Browser'), 0);
    assert.ok(matchScore('web fire', 'Firefox', 'Web Browser') > 0);
});

const mk = (id, p, extra) => ({ id, _providerPriority: p, ...extra });

test('ranking', () => {
    const rows   = [mk('web', 50), mk('app', 20), mk('pin', 90, { pinned: true }), mk('top', 99, { forceTop: true })];
    const usage  = { web: 10 };
    const ids    = o => rankResults(rows, { getScore: id => usage[id] ?? 0, ...o }).map(r => r.id);
    assert.deepEqual(ids({ text: 'x' }), ['top', 'pin', 'web', 'app']);
    assert.deepEqual(ids({}), ['top', 'pin', 'app', 'web']);
    assert.deepEqual(ids({ recentFirst: true }), ['top', 'pin', 'web', 'app']);
    assert.equal(dedupe([mk('a', 1), mk('a', 2)]).length, 1);
});

test('no category crowds out the others', () => {
    const apps = Array.from({ length: 12 }, (_, i) => mk(`app${i}`, 20));
    const out  = limitResults([...apps, mk('file', 30), mk('web', 50)], 8).map(r => r.id);
    assert.equal(out.length, 8);
    assert.ok(out.includes('file') && out.includes('web'));
    assert.equal(limitResults(apps, 8).length, 8);
});

test('calculator', () => {
    const cases = {
        '2+3*4': 14, '-2^2': -4, '2^-1': 0.5, '2^3^2': 512, '(1+2)*3': 9, '.5+1': 1.5, '10%3': 1,
        '20% of 50': 10, '2 pi': 2 * Math.PI, '3(4+1)': 15, 'sqrt(144)': 12, 'log10(1000)': 3,
        '1e3': 1000, '100 / 4 / 5': 5, '-(3)': -3, 'pi': Math.PI,
    };
    for (const [expr, want] of Object.entries(cases)) near(evaluate(expr), want);
    for (const bad of ['', 'e', 'hello', '1 2', '7zip', '2+', '(1', '1/0', 'constructor(1)', '(' .repeat(150) + '1'])
        assert.equal(evaluate(bad), null, bad);
});

test('decimal commas', () => {
    near(evaluate('5*1,19', true), 5.95);
    near(evaluate('5*1,19', false), 5.95);
    near(evaluate('1.234,50+1', true), 1235.5);
    near(evaluate('1,234.50+1', false), 1235.5);
    near(evaluate('1,234', true), 1.234);
    near(evaluate('1,234', false), 1234);
    near(evaluate('1.19*2', true), 2.38);
    assert.equal(normaliseNumbers('1.234.567', true), '1234567');
});

test('unit conversion', () => {
    const cases = {
        '100 km to miles': '62.1371 miles', '32F to C': '0 C', '-40 c to f': '-40 f', '1.5 kg in lbs': '3.30693 lbs',
        '1 GB to MB': '1024 MB', '100 bar to psi': '1450.38 psi', '100 km to m': '100000 m', '1 oz to ml': '29.5735 ml',
        '1 oz to g': '28.3495 g', '90 min to h': '1.5 h', '20 °C to °F': '68 F', '36 km/h to m/s': '10 m/s',
    };
    for (const [q, want] of Object.entries(cases)) assert.equal(convertUnits(q)?.result, want, q);
    for (const bad of ['5 km to kg', '5 apples to pears', 'go to work', '1 constructor to km', '1 constructor to constructor'])
        assert.equal(convertUnits(bad), null, bad);
});

test('terminal commands keep their arguments', () => {
    assert.deepEqual(terminalArgv(['ptyxis'], 'ls -la'), ['ptyxis', '--', 'bash', '-c', 'ls -la']);
    assert.deepEqual(terminalArgv(['/usr/bin/alacritty'], 'ls -la'), ['/usr/bin/alacritty', '-e', 'bash', '-c', 'ls -la']);
    assert.equal(terminalArgv(['kgx'], "echo 'a' # x", true).at(-1), "echo 'a' # x\nexec bash");
    assert.equal(terminalArgv(['tilix'], "echo 'a'").at(-1), "bash -c 'echo '\\''a'\\'''");
});

test('file queries', () => {
    assert.equal(expandPath('~/Documents/', '/home/me'), '/home/me/Documents');
    assert.equal(expandPath('~', '/home/me'), '/home/me');
    assert.equal(expandPath('/', '/home/me'), '/');
    assert.equal(expandPath('relative', '/home/me'), null);
    assert.equal(escapeSparql('a"b\\c\n'), 'a\\"b\\\\c\\n');
    assert.ok(!buildFileQuery('") } DROP', ['file:///h']).includes('"") }'));
});

test('timers', () => {
    assert.equal(timer.parseDuration('1h30m standup'), 5400);
    assert.equal(timer.parseDuration('25'), 1500);
    assert.equal(timer.parseDuration('5 mangos'), 0);
    assert.equal(timer.extractLabel('25m tea'), 'tea');
    assert.equal(timer.elapsedText('5m', '14:00', 0), '5m elapsed');
    assert.equal(timer.elapsedText('5m', '14:00', 300), '5m elapsed at 14:00');
    assert.deepEqual(timer.parseSavedTimers([{ label: 'a', labelRaw: '', display: '5m', endUsec: 1, x: 2 }, null, { label: 1 }]),
        [{ label: 'a', labelRaw: '', display: '5m', endUsec: 1 }]);
    assert.deepEqual(timer.parseSavedTimers('junk'), []);
});
