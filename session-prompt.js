/**
 * Per-session prompt editor for Better Experience.
 *
 * Integrated from @local/dsh-session-prompt@1.2.1. Each live Agent gets its
 * own scoped system-prompt section. The section reads that session's mutable
 * entry from `session-prompts/<sessionId>.md`; saving in the UI updates this
 * process immediately, while other sessions and child agents keep their own
 * scope. Clearing the text withdraws it. The plugin-level
 * `enableSessionPrompt` switch makes every section return empty while off
 * without deleting any saved prompt files.
 */
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

const SECTION_PREFIX = 'local:session-fixed-prompt:'
const SECTION_ORDER = 450
const SESSION_ID = /^session-[A-Za-z0-9-]{1,120}$/
const MAX_CHARS = 100000
const MAX_REQUEST_BYTES = 1024 * 1024
const API_PREFIX = '/api/session-prompt'

export function normalizePrompt(value) {
  return String(value).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
}

export function promptDirectory() {
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh-0.3')
  return join(home, 'session-prompts')
}

function assertSessionId(sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) {
    throw Object.assign(new Error('会话标识无效。'), { code: 'bad-session', status: 400 })
  }
  return sessionId
}

function promptPath(sessionId) {
  return join(promptDirectory(), `${assertSessionId(sessionId)}.md`)
}

export function readPromptFile(sessionId) {
  try {
    return normalizePrompt(readFileSync(promptPath(sessionId), 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return ''
    throw error
  }
}

/** Atomic replace; removing a prompt is explicit and only happens on save. */
export function writePromptFile(sessionId, text) {
  const file = promptPath(sessionId)
  if (text.length === 0) {
    try { unlinkSync(file) } catch (error) { if (error?.code !== 'ENOENT') throw error }
    return
  }
  const dir = promptDirectory()
  mkdirSync(dir, { recursive: true })
  const temporary = join(dir, `.${sessionId}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`)
  try {
    writeFileSync(temporary, `${text}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    renameSync(temporary, file)
  } catch (error) {
    try { unlinkSync(temporary) } catch {}
    throw error
  }
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
}

function success(value) {
  return json({ ok: true, value })
}

function failure(error) {
  const code = typeof error?.code === 'string' && !error.code.startsWith('E') ? error.code : 'internal'
  const message = code === 'internal' ? '本地提示词读写失败，请稍后重试。' : String(error.message || '请求失败。')
  return json({ ok: false, error: { code, message } }, error?.status || 200)
}

async function readArgs(request) {
  const raw = await request.text()
  if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) {
    throw Object.assign(new Error('提交的内容过大。'), { code: 'too-large', status: 413 })
  }
  let args
  try { args = raw.length === 0 ? {} : JSON.parse(raw) }
  catch { throw Object.assign(new Error('请求内容不是有效的 JSON。'), { code: 'bad-request', status: 400 }) }
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw Object.assign(new Error('请求参数无效。'), { code: 'bad-request', status: 400 })
  }
  return args
}

function assertLiveAgent(ctx, sessionId) {
  assertSessionId(sessionId)
  if (!ctx.agents.list().some(agent => agent?.id === sessionId)) {
    throw Object.assign(new Error('当前会话没有活动的智能体；请先打开该会话再设置提示词。'), { code: 'not-active' })
  }
}

function registerRoutes(ctx, prompts) {
  ctx.inject(['connection'], (connectionCtx) => {
    let registry
    try { registry = connectionCtx.connection?.fetch } catch { registry = undefined }
    if (!registry || typeof registry.register !== 'function') {
      ctx.logger.warn('session prompt editor: native Fetch registry is unavailable')
      return
    }

    const mount = (endpoint, handler) => {
      try {
        // register() returns an effect-backed disposer owned by this context;
        // we read the getter on connectionCtx so the route is released when
        // this child scope (and with it this plugin) unloads.
        registry.register({ path: `${API_PREFIX}/${endpoint}`, methods: ['POST'], requestBody: 'buffered', fetch: handler })
      } catch (error) {
        ctx.logger.warn('session prompt editor: route %s failed: %s', endpoint, String(error))
      }
    }

    mount('read', async (request) => {
      try {
        const args = await readArgs(request)
        const sessionId = assertSessionId(args.sessionId)
        assertLiveAgent(ctx, sessionId)
        const text = readPromptFile(sessionId)
        return success({ sessionId, text, chars: text.length, maxChars: MAX_CHARS })
      } catch (error) { return failure(error) }
    })

    mount('save', async (request) => {
      let sessionId
      try {
        const args = await readArgs(request)
        sessionId = assertSessionId(args.sessionId)
        assertLiveAgent(ctx, sessionId)
        if (typeof args.text !== 'string') {
          throw Object.assign(new Error('提示词必须是文本。'), { code: 'bad-text', status: 400 })
        }
        const text = normalizePrompt(args.text)
        if (text.length > MAX_CHARS) {
          throw Object.assign(new Error(`提示词不能超过 ${MAX_CHARS.toLocaleString('en-US')} 个字符（当前 ${text.length.toLocaleString('en-US')} 个）。`), { code: 'too-large' })
        }
        writePromptFile(sessionId, text)
        if (text.length === 0) prompts.delete(sessionId)
        else prompts.set(sessionId, text)
        ctx.logger.info('session prompt saved: session=%s chars=%d', sessionId, text.length)
        return success({ sessionId, text, chars: text.length, maxChars: MAX_CHARS })
      } catch (error) {
        ctx.logger.warn('session prompt save failed: session=%s code=%s error=%s', sessionId ?? 'invalid', String(error?.code), String(error?.message || error))
        return failure(error)
      }
    })
  })
}

/**
 * @param ctx - plugin context (accepts a Cordis `.inject()`).
 * @param options.isEnabled - live feature-switch reader; returning false makes
 *   every attached section contribute empty text (saved files are preserved).
 */
export function applySessionPrompt(ctx, options = {}) {
  const featureOn = () => {
    try {
      return typeof options.isEnabled === 'function' ? options.isEnabled() !== false : true
    } catch {
      return true
    }
  }

  const mount = (scoped) => {
    // One mutable entry per live session, not one fixed binding. The closure
    // registered in each Agent reads only its own id; no global section is added.
    const prompts = new Map()
    const promptFibers = new WeakMap()
    const attachedAgents = new Set()

    const refresh = (sessionId) => {
      try {
        const text = readPromptFile(sessionId)
        if (text.length === 0) prompts.delete(sessionId)
        else prompts.set(sessionId, text)
      } catch (error) {
        prompts.delete(sessionId)
        scoped.logger.warn('session prompt load failed: session=%s error=%s', sessionId, String(error))
      }
    }

    const installPrompt = (agent) => {
      const sessionId = agent?.id
      if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return undefined
      const existing = promptFibers.get(agent)
      if (existing !== undefined) return existing
      refresh(sessionId)
      const fiber = agent.ctx.inject(['systemPrompt'], (scope) => {
        scope.systemPrompt.section({
          name: `${SECTION_PREFIX}${sessionId}`,
          order: SECTION_ORDER,
          // Evaluated for each assembly. Empty text withdraws the instructions
          // without retiring the source or touching another Agent's prompt.
          text: () => (featureOn() ? prompts.get(sessionId) ?? '' : ''),
          interpolate: false,
          retirement: 'The user-defined prompt for this session is no longer active.',
        })
      })
      promptFibers.set(agent, fiber)
      attachedAgents.add(agent)
      scoped.logger.info('session prompt scope bound: session=%s chars=%d', sessionId, (prompts.get(sessionId) ?? '').length)
      return fiber
    }

    const disposePrompt = async (agent) => {
      const fiber = promptFibers.get(agent)
      if (fiber === undefined) return
      promptFibers.delete(agent)
      attachedAgents.delete(agent)
      await fiber.dispose()
    }

    for (const agent of scoped.agents.list()) installPrompt(agent)

    scoped.on('agent/created', async ({ agent }) => {
      const fiber = installPrompt(agent)
      if (fiber !== undefined) await fiber
    })
    scoped.on('agent/disposed', async ({ agent }) => {
      const sessionId = agent?.id
      try {
        await disposePrompt(agent)
        if (typeof sessionId === 'string') prompts.delete(sessionId)
      } catch (error) {
        scoped.logger.warn('session prompt cleanup failed: %s', String(error))
      }
    })
    scoped.effect(() => async () => {
      for (const agent of [...attachedAgents]) await disposePrompt(agent)
    })

    registerRoutes(scoped, prompts)
  }

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['systemPrompt', 'agents'], mount)
  }
  // Small embedding/test contexts without Cordis injection still work.
  return mount(ctx)
}
