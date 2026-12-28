import { moveTypedCallings } from './callings.ts'
import { script } from './new-ward.ts'

script(async () => {
  const count = await moveTypedCallings()
  console.log(`Moved ${count} ${count === 1 ? 'calling' : 'callings'} from members to Leaders and callings. Only leaders see them.`)
})
