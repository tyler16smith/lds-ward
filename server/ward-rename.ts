import { renameWard, script } from './new-ward.ts'

script(async () => {
  const [from, to] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  if (!from || !to) throw new Error('Say the old address and the new one: npm run ward:rename -- provo-ysa-180 provo-ysa-181')
  await renameWard(from, to)
  console.log(`The ward at /${from} is now at /${to}. Old links still work.`)
})
