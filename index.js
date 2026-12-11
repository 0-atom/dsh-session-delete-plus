/**
 * dsh-session-delete-plus — 工作区侧栏「删除会话 / 归档全部会话 / 删除全部会话」（Host 半）
 *
 * 能力：
 *   - 在 ctx.webServer 注册 POST /dsh-session-delete-plus/{delete,delete-all,archive-all}
 *     路由，浏览器同源 fetch 调用（客户端半见 client.js）；
 *     路由、样式类、菜单标记均使用独立命名空间，与原版 dsh-session-delete 可共存；
 *   - 删除 = 受限沙箱内移除会话日志目录（workspace-write，root 限定该会话所属
 *     项目目录），成功后才归档隐藏 + 从工作区账目 detach（先文件后簿记，
 *     失败时行保持可见、错误直达对话框）；
 *   - 本进程打开过的（live）会话删除后就地卸载内存条目，无需重启 DSH；
 *     正在跑任务的会话删除后其循环会报错、删除当前会话会断掉当前窗口（确认框兜底）。
 *
 * 挂载（profile 的 cordis.patch.yml，随包自动生效）：
 *   - insert:
 *       - id: dsh-session-delete-plus
 *         name: dsh-session-delete-plus
 *
 * 依赖服务（inject）：webServer、shell、sessionPersistence、workspaceRegistry、sessions。
 *
 * 0.2.2-rc.5 兼容修复（2026-12-09）：sessionPersistence.list() 在 0.2.x 返回
 * 快照 { header, location, … } 而非 0.1.x 的 header；查找与定位改为同时兼容两代
 * 形态（快照自带 location 时直接使用，不再调用 locate）。Shell 服务的执行方法
 * 在 0.2.x 改名 execute（0.1.x 为 run），且需 await 其 result() 才结算。
 * 另补 projcache 缓存清理（原版只删会话目录，会在 storages 里留孤儿 json）。
 */
import { rmSync } from 'node:fs';

const MODULE = '[dsh-session-delete-plus]';

function log(...args) {
  console.error(MODULE, ...args);
}

function textOf(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v.text === 'string') return v.text;
  try {
    return String(v);
  } catch {
    return '';
  }
}

function dirname(p) {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i <= 0 ? '' : p.slice(0, i);
}

/** POSIX 单引号转义：bash 双引号内特殊字符（$ ` \ !）在此全部保持字面量。 */
function shSingle(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

/**
 * 按路径分隔符分派删除命令：/-路径走 POSIX bash rm，\-路径走 pwsh
 * Remove-Item（win32 部署组合的是 pwsh 执行器）。
 */
function removalCommand(dir, isWin) {
  if (isWin) {
    const lit = "'" + String(dir).replace(/'/g, "''") + "'";
    return 'Remove-Item -LiteralPath ' + lit + ' -Recurse -Force -ErrorAction Stop';
  }
  return 'rm -rf -- ' + shSingle(dir);
}

/** 请求体上限 64 KiB（本地工具定位，防御异常大请求体）。 */
const MAX_BODY_BYTES = 64 * 1024;

/** 会话/工作区 id 格式白名单：本地 API 的防御纵深，并保证 projcache 文件名拼接安全。 */
function isSafeId(v) {
  return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(v);
}

/** 收集并解析 JSON 请求体；空体返回 {}，非法 JSON 或超限返回 null。 */
async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(c);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

/** 两代 sessionPersistence.list() 形态兼容：0.2.x 快照 { header } 或 0.1.x header 本体。 */
function idOfEntry(entry) {
  if (entry === null || entry === undefined) return undefined;
  if (typeof entry.id === 'string') return entry.id;
  if (entry.header !== null && entry.header !== undefined && typeof entry.header.id === 'string') return entry.header.id;
  return undefined;
}

/**
 * 删除一个会话：定位日志 → 沙箱 rm 目录 → 归档 + detach 簿记 → projcache →
 * 内存卸载（detachEntered，本进程打开过的会话无需重启 DSH）。
 * 结果写入 report（deleted/live/missing/failed 四类）。
 */
async function deleteOne(deps, id, report) {
  /* 0.2.2：本进程打开过的会话会驻留 store 直到重启（SessionStore 无公开卸载 API）。
     store/detachEntered 为 TS private、运行时可及；不再直接拒绝，删除成功后顺带卸载。
     若未来版本私有结构变了（取不到），退回原「live 拒绝」语义。 */
  let liveEntry;
  try {
    const store = deps.sessions.store;
    if (store !== undefined && store !== null && typeof store.get === 'function') liveEntry = store.get(id);
  } catch {
    liveEntry = undefined;
  }
  if (liveEntry !== undefined && typeof deps.sessions.detachEntered !== 'function') {
    report.live.push(id);
    return;
  }
  let entry;
  try {
    const entries = await deps.persistence.list();
    entry = Array.isArray(entries) ? entries.find((h) => idOfEntry(h) === id) : undefined;
  } catch (e) {
    report.failed.push({ id, code: 'list-failed', detail: textOf(e && e.message) });
    return;
  }
  if (entry === undefined) {
    report.missing.push(id);
    return;
  }
  let loc;
  try {
    if (entry.location !== undefined && entry.location !== null && typeof entry.location.path === 'string') {
      loc = entry.location; /* 0.2.x 快照自带 location */
    } else {
      loc = deps.persistence.locate(entry.header !== undefined ? entry.header : entry);
    }
  } catch {
    loc = undefined;
  }
  if (loc === undefined || typeof loc.path !== 'string' || loc.path === '') {
    report.failed.push({ id, code: 'no-location' });
    return;
  }
  const dir = dirname(loc.path);
  const parent = dirname(dir);
  if (dir === '' || parent === '') {
    report.failed.push({ id, code: 'bad-path' });
    return;
  }
  /* 1) 先删文件：受限沙箱（root=该项目目录）。失败则无任何状态变化。 */
  let res;
  try {
    const spec = await deps.shell.resolve({
      command: removalCommand(dir, loc.path.indexOf('\\') !== -1),
      timeoutMs: 30_000,
      sandboxPolicy: { mode: 'workspace-write', workspaceRoot: parent },
    });
    /* 0.2.2 兼容：Shell 服务 0.1.x 的 run(spec) 改名为 execute(spec)，且返回的是
       刚启动的进程句柄；退出码/输出/沙箱事实要再 await 前台投影 result()。 */
    const execution = await deps.shell.execute(spec);
    res = await execution.result();
  } catch (e) {
    report.failed.push({ id, code: 'run-error', detail: textOf(e && e.message) });
    return;
  }
  const denied = res.sandbox !== undefined && res.sandbox.denied === true;
  if (res.exitCode !== 0) {
    report.failed.push({ id, code: denied ? 'sandbox-denied' : 'rm-failed', detail: textOf(res.stderr) });
    return;
  }
  /* 2) 文件已删，做簿记：归档隐藏 + 工作区账目 detach。失败仅影响显示。 */
  try {
    await deps.registry.archiveSession(id);
  } catch {
    /* 已归档或竞态：忽略 */
  }
  try {
    for (const w of deps.registry.list()) {
      if (w.sessionIds.includes(id)) {
        await w.detachSession(id);
        break;
      }
    }
  } catch {
    /* 下次重启自愈 */
  }
  /* 顺手清 projcache 缓存 json（<root>/storages/session_projcache/sessions/<id>.json）：
     锚定「sessions/<proj>/<id>/」三段结构反推存储根（项目目录恰好叫 sessions 也不误判），
     force 删除（不存在即跳过），失败不改变删除结果。 */
  try {
    const parts = String(loc.path).split(/[\\/]+/);
    let si = -1;
    for (let i = parts.length - 1; i > 0; i -= 1) {
      if (parts[i] === 'sessions' && parts[i + 2] === id) {
        si = i;
        break;
      }
    }
    if (si > 0) {
      rmSync(parts.slice(0, si).join('/') + '/storages/session_projcache/sessions/' + id + '.json', { force: true });
    }
  } catch {
    /* 缓存孤儿文件无害 */
  }
  /* 3) 内存卸载：摘 store 条目并发出配对 disposal（正规 detachEntered 路径）。
     正在跑 agent 的循环可能因此报错、删除当前会话会断掉当前窗口——弹窗确认兜底。 */
  if (liveEntry !== undefined) {
    try {
      deps.sessions.detachEntered(liveEntry);
    } catch {
      /* 卸载失败：行与文件均已删除，重启后内存自然换新 */
    }
  }
  report.deleted.push(id);
}

export default {
  name: 'dsh-session-delete-plus',
  inject: ['webServer', 'shell', 'sessionPersistence', 'workspaceRegistry', 'sessions'],
  apply(ctx) {
    const deps = {
      shell: ctx.shell,
      persistence: ctx.sessionPersistence,
      registry: ctx.workspaceRegistry,
      sessions: ctx.sessions,
    };

    const routes = [
      {
        path: '/dsh-session-delete-plus/delete',
        handler: async (req, res) => {
          const body = await readJsonBody(req);
          if (body === null || !isSafeId(body.sessionId)) {
            sendJson(res, 400, { ok: false, code: 'bad-args' });
            return;
          }
          const report = { deleted: [], live: [], missing: [], failed: [] };
          await deleteOne(deps, body.sessionId, report);
          if (report.deleted.length > 0) sendJson(res, 200, { ok: true });
          else if (report.live.length > 0) sendJson(res, 409, { ok: false, code: 'live' });
          else if (report.missing.length > 0) sendJson(res, 404, { ok: false, code: 'missing' });
          else {
            const f = report.failed[0];
            sendJson(res, 500, { ok: false, code: f === undefined ? 'unknown' : f.code, detail: f === undefined ? '' : f.detail });
          }
        },
      },
      {
        path: '/dsh-session-delete-plus/delete-all',
        handler: async (req, res) => {
          const body = await readJsonBody(req);
          if (body === null || !isSafeId(body.workspaceId)) {
            sendJson(res, 400, { ok: false, code: 'bad-args' });
            return;
          }
          const w = deps.registry.get(body.workspaceId);
          if (w === undefined) {
            sendJson(res, 404, { ok: false, code: 'unknown-workspace' });
            return;
          }
          const report = { deleted: [], live: [], missing: [], failed: [] };
          for (const id of [...w.sessionIds]) await deleteOne(deps, id, report);
          sendJson(res, 200, {
            ok: true,
            deleted: report.deleted.length,
            live: report.live.length,
            missing: report.missing.length,
            failed: report.failed,
          });
        },
      },
      {
        path: '/dsh-session-delete-plus/archive-all',
        handler: async (req, res) => {
          const body = await readJsonBody(req);
          if (body === null || !isSafeId(body.workspaceId)) {
            sendJson(res, 400, { ok: false, code: 'bad-args' });
            return;
          }
          const w = deps.registry.get(body.workspaceId);
          if (w === undefined) {
            sendJson(res, 404, { ok: false, code: 'unknown-workspace' });
            return;
          }
          const archivedSet = new Set(deps.registry.archivedSessionIds);
          let count = 0;
          const failed = [];
          for (const id of [...w.sessionIds]) {
            if (archivedSet.has(id)) continue;
            try {
              await deps.registry.archiveSession(id);
              count += 1;
            } catch {
              failed.push(id);
            }
          }
          sendJson(res, 200, { ok: true, archived: count, failed });
        },
      },
    ];

    for (const r of routes) {
      ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: r.path, handler: r.handler }));
    }
    log('host ready: POST /dsh-session-delete-plus/{delete,delete-all,archive-all}');
  },
};
