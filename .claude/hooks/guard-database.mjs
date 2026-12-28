// Before Claude runs a shell command, stop the ones that can erase or bypass the database history.
// This catches mistakes. It is not a security boundary.
import { readFileSync } from 'node:fs'

const { tool_input: input } = JSON.parse(readFileSync(0, 'utf8'))
// Only look at commands being run, so searching for or writing about these words is fine.
const commands = (input?.command ?? '')
  .split(/[;&|\n]+/)
  .map((part) => part.trim().replace(/^(?:\w+=(?:'[^']*'|"[^"]*"|\S*)\s+)+/, ''))
  .filter((part) => /^(npm|npx|node|tsx|drizzle-kit|\S*node_modules\/\.bin\/\S+)\s/.test(part))

const rules = [
  {
    test: /drizzle-kit\S*\s+push|db:push/,
    decision: 'deny',
    reason: 'This project uses migrations. Edit server/schema.ts, run `npm run db:generate`, read the SQL, then `npm run db:migrate`.',
  },
  {
    test: /(db:seed|server\/seed).*--reset/,
    decision: 'ask',
    reason: 'This erases every table in the database that DATABASE_URL points at.',
  },
  {
    test: /(db:migrate|server\/migrate).*--hosted/,
    decision: 'ask',
    reason: 'This changes a hosted database. Test the migration on a Neon branch first.',
  },
]

const hit = rules.find((rule) => commands.some((command) => rule.test.test(command)))
if (hit) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: hit.decision,
        permissionDecisionReason: hit.reason,
      },
    }),
  )
}
