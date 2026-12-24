import { FoundryAI } from './ai.js'
import { resolveDshHome } from './fs-utils.js'
import { FoundryLibrary } from './library.js'
import { ReadonlySkills } from './readonly.js'
import { createHealthResource, createRpcHandler } from './routes.js'
import { registerTools } from './tools.js'

export const name = 'skill-foundry'
export const inject = ['webServer', 'tools']

/**
 * Host half of dsh-skill-foundry. The Host owns all filesystem, archive and
 * model work; the browser only renders data from the authenticated RPC route.
 */
export function apply(ctx) {
  const library = new FoundryLibrary({ dshHome: resolveDshHome(process.env) })
  library.readonly = new ReadonlySkills(ctx, { skillsRoot: library.skillsRoot })
  const ai = new FoundryAI(ctx, library)
  const handler = createRpcHandler({ ctx, library, ai, logger: ctx.logger })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/skill-foundry/rpc',
    auth: 'required',
    handler,
  }), 'skill-foundry: rpc route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/skill-foundry/health',
    auth: 'required',
    resource: createHealthResource(),
  }), 'skill-foundry: health route')

  ctx.effect(() => registerTools(ctx, library, ai), 'skill-foundry: tools')
}
