import { useLocation, useNavigate } from 'react-router-dom'

/**
 * People post date nights and rides without an account, so a private link is how
 * they take a post down. The key sits after the #, which browsers never send to a server.
 */
export function useManageLink() {
  const { hash } = useLocation()
  const navigate = useNavigate()
  const [, id, token] = /^#manage=(\d+)\.([\w-]+)$/.exec(hash) ?? []
  return {
    managed: id ? { id: Number(id), token } : null,
    manage: (post: { id: number; manageToken: string }) => {
      navigate({ hash: `manage=${post.id}.${post.manageToken}` })
      window.scrollTo(0, 0)
    },
    stop: () => navigate({ hash: '' }, { replace: true }),
  }
}
