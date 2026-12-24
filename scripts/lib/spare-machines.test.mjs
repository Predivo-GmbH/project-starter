// The staging tests of a push move to a fresh GitHub machine when the web host never answered the first one, and only then.
// The check itself is taken out of the deploy workflow and really run in bash, with a curl and a sleep that are stand-ins.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// The starter keeps this workflow as deploy-supabase-staged.yml.template; a project made from it keeps it as deploy.yml.
// It is found by its staging deploy, so a project that loses its staging tests fails here. A static project has neither.
const workflows = new URL('../../.github/workflows/', import.meta.url)
const names = fs.readdirSync(workflows).filter((name) => /^deploy.*\.ya?ml(\.template)?$/.test(name))
const found = names.map((name) => fs.readFileSync(new URL(name, workflows), 'utf8').replaceAll('\r\n', '\n'))
  .filter((text) => /^ {2}deploy-staging:/m.test(text))
if (names.some((name) => name.endsWith('.template'))) assert.equal(found.length, 1, 'the starter must have exactly one deploy workflow with a staging deploy')
const deploy = found[0]
const skip = deploy ? false : 'this project has no staging deploy (job deploy-staging)'

/** One job's text without its comments. */
function job(name) {
  const after = deploy.split(`\n  ${name}:\n`)
  assert.equal(after.length, 2, `the deploy workflow must have exactly one job ${name}`)
  return after[1].split(/\n {2}[\w-]+:\n/)[0].replace(/^\s*#.*\n/gm, '')
}

/** The shell script of the step "Verify staging is alive", as GitHub would run it. */
function aliveScript() {
  const step = job('e2e-staging').split(/\n(?= {6}- )/).find((part) => part.includes('- name: Verify staging is alive'))
  assert.ok(step, 'e2e-staging has no step "Verify staging is alive"')
  assert.match(step, /\n {8}id: alive\n/)
  const [, body] = step.split('\n        run: |\n')
  return body.split('\n').map((line) => line.slice(10)).join('\n').replace(/\$\{\{[^}]*\}\}/g, 'x')
}

/** Run it: `codes` are what curl prints per try; a code of "000" also makes curl fail, as the real one does. */
function run(codes, follows, machine = 'github-hosted') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alive-'))
  try {
    const stubs = [
      'n=0',
      'sleep() { :; }',
      'curl() { local c; read -r c < codes; tail -n +2 codes > rest; mv rest codes; printf %s "$c"; [ "$c" != 000 ]; }',
    ].join('\n')
    fs.writeFileSync(path.join(dir, 'codes'), codes.join('\n') + '\n')
    fs.writeFileSync(path.join(dir, 'output'), '')
    fs.writeFileSync(path.join(dir, 'step.sh'), `${stubs}\n${aliveScript()}`)
    const { status, stdout, stderr } = spawnSync('bash', ['-e', 'step.sh'], {
      cwd: dir, encoding: 'utf8', timeout: 30_000, env: { ...process.env, GITHUB_OUTPUT: 'output', NEXT_MACHINE_FOLLOWS: follows, RUNNER_ENVIRONMENT: machine },
    })
    return { status, output: fs.readFileSync(path.join(dir, 'output'), 'utf8').trim(), log: stdout + stderr }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const SILENT = Array(6).fill('000')

test('a host that answers lets the tests run', { skip }, () => {
  for (const codes of [['200'], ['000', '000', '200']]) {
    const { status, output, log } = run(codes, 'true')
    assert.equal(status, 0, log)
    assert.equal(output, '')
    assert.match(log, /health check passed/)
  }
})

test('no answer at all hands over to the next machine, when there is one', { skip }, () => {
  const { status, output, log } = run(SILENT, 'true')
  assert.equal(status, 0, log)
  assert.equal(output, 'host_silent=true')
})

test('no answer at all is red on a release, on the last machine, and on a machine of our own', { skip }, () => {
  for (const [follows, machine] of [['false', 'github-hosted'], ['true', 'self-hosted']]) {
    const { status, output, log } = run(SILENT, follows, machine)
    assert.equal(status, 1, log)
    assert.equal(output, '')
    assert.match(log, /::error::The web host did not answer/)
  }
})

test('any real answer keeps the run on its machine: green with a later 200, else red, never handed over', { skip }, () => {
  const recovered = run(['000', '500', '200'], 'true')
  assert.equal(recovered.status, 0, recovered.log)
  assert.equal(recovered.output, '')
  for (const code of ['500', '401', '403']) {
    for (const codes of [Array(6).fill(code), ['000', '000', code, '000', '000', '000']]) {
      const { status, output, log } = run(codes, 'true')
      assert.equal(status, 1, log)
      assert.equal(output, '')
      assert.match(log, /::error::Staging returned HTTP/)
    }
  }
})

test('only a push has spare machines, two of them, and the last one has no successor', { skip }, () => {
  assert.match(job('e2e-staging'), /\n {6}NEXT_MACHINE_FOLLOWS: \$\{\{ github\.event_name == 'push' \}\}\n/)
  // Without this output a silent host would leave the first job green, both spare jobs skipped and no test run.
  assert.ok(job('e2e-staging').includes('\n    outputs:\n      host_silent: ${{ steps.alive.outputs.host_silent }}\n'), 'e2e-staging must export host_silent')
  for (const [name, before, follows] of [
    ['e2e-staging-machine-2', 'e2e-staging', 'true'],
    ['e2e-staging-machine-3', 'e2e-staging-machine-2', 'false'],
  ]) {
    const text = job(name)
    assert.match(text, new RegExp(`^ {4}needs: ${before}\n`))
    assert.ok(text.includes(`\n    if: \${{ !cancelled() && github.event_name == 'push' && needs.${before}.outputs.host_silent == 'true' }}\n`), name)
    assert.ok(text.includes(`\n      NEXT_MACHINE_FOLLOWS: '${follows}'\n`), name)
    assert.match(text, /\n {4}steps: \*e2e-staging-steps\n/)
    assert.equal(text.includes('host_silent: ${{ steps.alive.outputs.host_silent }}'), follows === 'true', name)
  }
  assert.doesNotMatch(deploy, /e2e-staging-machine-4/)
  for (const name of ['e2e-staging', 'e2e-staging-machine-2', 'e2e-staging-machine-3']) assert.doesNotMatch(job(name), /continue-on-error/)
})

test('a machine without an answer runs no test, and a release still needs e2e-staging itself', { skip }, () => {
  const steps = job('e2e-staging').split(/\n(?= {6}- )/)
  const step = (name) => steps.find((part) => part.includes(`- name: ${name}`))
  assert.match(step('Run staging E2E tests'), /\n {8}if: steps\.alive\.outputs\.host_silent != 'true'\n/)
  assert.match(step('Upload test results'), /\n {8}if: always\(\) && steps\.alive\.outputs\.host_silent != 'true'\n/)
  assert.match(job('deploy'), /^ {4}needs: \[[^\n]*\be2e-staging\b(?!-machine)[^\n]*\]\n/)
  assert.match(job('deploy'), /\n {4}if: github\.event_name == 'workflow_dispatch' && /)
})
