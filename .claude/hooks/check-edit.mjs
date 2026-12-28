// After Claude edits a source file, lint it and typecheck the project. Claude sees any problem right away.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const { tool_input: input } = JSON.parse(readFileSync(0, 'utf8'))
const file = input?.file_path ?? ''
if (!/\.tsx?$/.test(file) || !file.startsWith(process.cwd() + '/')) process.exit(0)

const run = (tool, args) => spawnSync(`node_modules/.bin/${tool}`, args, { encoding: 'utf8' })
const failed = [run('oxlint', ['--deny-warnings', file]), run('tsc', ['-b'])].filter((r) => r.status !== 0)
if (failed.length > 0) {
  console.error(failed.map((r) => r.error?.message ?? r.stdout + r.stderr).join('\n').slice(0, 6000))
  process.exit(2)
}
