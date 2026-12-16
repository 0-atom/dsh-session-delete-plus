/**
 * dsh-session-delete-plus — 工作区侧栏「删除会话 / 归档全部会话 / 删除全部会话」（Client 半）
 *
 * 形态：dsh.client web bundle（由 __ModuleLoader__ 按需加载的普通模块，
 * 浏览器全局 fetch/document 可用；无 React 依赖）。
 *
 * 机制：
 *   - document 捕获点击 + React fiber 读取行数据（会话/工作区 id）；
 *   - MutationObserver 监听菜单挂载，克隆现有菜单项 DOM 注入新命令
 *     （danger 样式复用「删除工作区」项，样式与主题自动一致）；
 *   - 操作经同源 fetch POST /dsh-session-delete-plus/{delete,delete-all,archive-all}
 *     调 Host 半（见 index.js）。
 *
 * 0.2.x 前端兼容要点：
 *   - 会话行判别用 onOpen（0.2.x 起归档移入菜单贡献，onArchive 不复存在）；
 *   - 工作区行 ProjectRowItem 不再传 actions，以 group.key/workspaceId + onCreate 判别；
 *   - 菜单项 id 为命名空间格式（如 session.fork/fork），分类用包含式匹配；
 *   - 右键（contextmenu）同样弹菜单，故也记行，不再只认 click；
 *   - 菜单视口找不到 div[role="presentation"] 时回退扫描首个含按钮的 div。
 *
 * 命名空间：样式类 sdplus-*、菜单标记 data-sdplus、模块 id 'dsh-session-delete-plus'，
 * 与原版 dsh-session-delete 互不冲突。
 */
window.__ModuleLoader__.load({
	id: "dsh-session-delete-plus",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;

		function apply(ctx) {
			if (typeof document === "undefined" || document.body === null) return;

			/* ---- 样式：自挂 <style data-plugin="dsh-session-delete-plus">，随插件卸载移除 ---- */
			var styleTag = document.createElement("style");
			styleTag.setAttribute("data-plugin", "dsh-session-delete-plus");
			styleTag.textContent = [
				".sdplus-overlay{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;}",
				".sdplus-modal{min-width:340px;max-width:460px;background:var(--dsw-alias-button-elevated-fill,#fff);color:var(--dsw-alias-label-primary,#1a1a1a);border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.08));border-radius:12px;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,.28);}",
				".sdplus-title{font-size:16px;font-weight:600;margin:0 0 8px;}",
				".sdplus-body{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#555);margin:0;white-space:pre-wrap;word-break:break-all;}",
				".sdplus-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#d92d20);margin:8px 0 0;white-space:pre-wrap;}",
				".sdplus-footer{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;}",
				".sdplus-btn{min-width:76px;height:30px;padding:0 12px;border-radius:8px;font-size:13px;cursor:pointer;border:1px solid var(--dsw-alias-border-l,rgba(9,9,11,.2));background:transparent;color:inherit;}",
				".sdplus-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));}",
				".sdplus-btn-primary{background:var(--dsw-alias-state-business-primary,#2f6fed);border-color:transparent;color:var(--dsw-alias-label-primary-inverted,#fff);}",
				".sdplus-btn-primary.sdplus-danger{background:var(--dsw-alias-state-error-primary,#d92d20);}",
				".sdplus-btn-primary:disabled{opacity:.55;cursor:default;}"
			].join("\n");
			document.head.appendChild(styleTag);

			/* ---- 语言（跟随 GUI locale；默认中文） ----
			   LocaleSnapshot 形如 { active, locales, revision }；Host 存储的偏好
			   在插件激活后才异步送达，切换/送达都经 locale/change 事件通知。 */
			var locale = (typeof ctx.get === "function") ? ctx.get("locale") : undefined;
			function langOf(snap) {
				var lid = typeof snap === "string" ? snap : (snap !== null && snap !== undefined && typeof snap.active === "string" ? snap.active : "");
				return lid.toLowerCase().indexOf("en") === 0 ? "en" : "zh";
			}
			var lang = "zh";
			try {
				if (locale !== undefined && typeof locale.getLocale === "function") lang = langOf(locale.getLocale());
			} catch (e) {}

			var DICT = {
				zh: {
					deleteSession: "删除会话", archiveAll: "归档全部会话", deleteAll: "删除全部会话",
					delTitle: "删除会话",
					delBody: function (t) { return "将永久删除会话“" + t + "”的全部本地记录（含日志文件），不可恢复。若其正在运行或正被打开，将被强制终止。"; },
					archTitle: "归档全部会话",
					archBody: function (l, n) { return "将归档工作区“" + l + "”下未归档的 " + n + " 个会话。归档的会话不再显示，但记录保留。"; },
					archBody0: function (l) { return "将归档工作区“" + l + "”下全部未归档的会话。归档的会话不再显示，但记录保留。"; },
					delAllTitle: "删除全部会话",
					delAllBody: function (l, n) { return "将永久删除工作区“" + l + "”下全部 " + n + " 个会话（含已归档），不可恢复。运行中的会话将被强制终止并删除（未写完的输出可能丢失）。"; },
					delAllBody0: function (l) { return "将永久删除工作区“" + l + "”下全部会话（含已归档），不可恢复。运行中的会话将被强制终止并删除（未写完的输出可能丢失）。"; },
					cancel: "取消", ok: "好的", busy: "处理中…",
					errLive: "该会话驻留在 DSH 进程内存中且无法就地卸载，请重启 DSH 后再删除。",
					errMissing: "未找到该会话的持久化记录（可能从未写入磁盘）。",
					errSandbox: "沙箱拒绝了删除操作。",
					errRm: "删除会话文件失败。",
					errNetwork: "请求失败（服务不可达）。",
					errUnknown: "操作失败。",
					archResult: function (n, f) { return "已归档 " + n + " 个会话。" + (f > 0 ? "失败 " + f + " 个。" : ""); },
					delAllResult: function (d, lv, f) { return "已删除 " + d + " 个" + (lv > 0 ? "，跳过运行中 " + lv + " 个" : "") + (f > 0 ? "，失败 " + f + " 个" : "") + "。"; }
				},
				en: {
					deleteSession: "Delete Session", archiveAll: "Archive All Sessions", deleteAll: "Delete All Sessions",
					delTitle: "Delete session",
					delBody: function (t) { return "Permanently delete all local records (including the log file) of session “" + t + "”. This cannot be undone. If it is running or opened, it will be force-terminated."; },
					archTitle: "Archive all sessions",
					archBody: function (l, n) { return "Archive " + n + " unarchived sessions in workspace “" + l + "”. Archived sessions are hidden but kept."; },
					archBody0: function (l) { return "Archive all unarchived sessions in workspace “" + l + "”. Archived sessions are hidden but kept."; },
					delAllTitle: "Delete all sessions",
					delAllBody: function (l, n) { return "Permanently delete all " + n + " sessions (archived included) in workspace “" + l + "”. Running sessions are force-terminated and deleted (unflushed output may be lost). This cannot be undone."; },
					delAllBody0: function (l) { return "Permanently delete all sessions (archived included) in workspace “" + l + "”. Running sessions are force-terminated and deleted (unflushed output may be lost). This cannot be undone."; },
					cancel: "Cancel", ok: "OK", busy: "Working…",
					errLive: "This session is resident in DSH memory and cannot be unloaded in place. Restart DSH first.",
					errMissing: "No persisted record found for this session.",
					errSandbox: "The sandbox denied the deletion.",
					errRm: "Failed to remove session files.",
					errNetwork: "Request failed (service unreachable).",
					errUnknown: "Operation failed.",
					archResult: function (n, f) { return "Archived " + n + " session(s)." + (f > 0 ? " Failed: " + f + "." : ""); },
					delAllResult: function (d, lv, f) { return "Deleted " + d + "." + (lv > 0 ? " Skipped running: " + lv + "." : "") + (f > 0 ? " Failed: " + f + "." : ""); }
				}
			};
			var L = DICT[lang];
			/* 菜单项与弹窗都在打开时读 L，切换语言后重建即生效。 */
			ctx.on("locale/change", function (snap) {
				lang = langOf(snap);
				L = DICT[lang];
			});

			var ICONS = {
				trash: "M2.5 4.2h11M6.3 2h3.4M4.2 4.2l.6 8.6c0 .7.6 1.2 1.2 1.2h4c.7 0 1.2-.5 1.2-1.2l.6-8.6M6.5 7v4.2M9.5 7v4.2",
				archive: "M2.2 4.3h11.6M3.2 4.3v7.7c0 .9.7 1.6 1.6 1.6h6.4c.9 0 1.6-.7 1.6-1.6V4.3M6.4 7.8h3.2M2.2 4.3l.9-2.1h9.8l.9 2.1"
			};

			var pendingRow = null;
			var openModalClose = null;

			/* ---- Host 半通信：同源 fetch ---- */
			async function callApi(path, body) {
				var r;
				try {
					r = await fetch(path, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(body)
					});
				} catch (e) {
					return null;
				}
				try {
					return await r.json();
				} catch (e) {
					return null;
				}
			}

			function fiberOf(el) {
				try {
					var keys = Object.keys(el);
					for (var i = 0; i < keys.length; i++) {
						if (keys[i].indexOf("__reactFiber$") === 0) return el[keys[i]];
					}
				} catch (e) {}
				return null;
			}

			/** 从 React fiber 链上识别行组件的 props（0.2.x 行组件签名）。 */
			function rowTarget(rowEl) {
				var f = fiberOf(rowEl);
				var guard = 0;
				while (f !== null && f !== undefined && guard++ < 40) {
					var p = f.memoizedProps;
					if (p !== null && p !== undefined && typeof p === "object") {
						/* 会话行 SessionNodeItem：node + onOpen（0.2.x 起无 onArchive）。 */
						if (p.node !== null && p.node !== undefined && typeof p.node.id === "string" && typeof p.onOpen === "function") {
							return { kind: "session", id: p.node.id, title: String(p.node.title == null ? "" : p.node.title) };
						}
						/* 工作区行 ProjectRowItem：group.key + workspaceId + onCreate（无 actions）。 */
						if (p.group !== null && p.group !== undefined && typeof p.group.key === "string" && typeof p.onCreate === "function" && p.group.workspaceId !== undefined) {
							return { kind: "workspace", workspaceId: String(p.group.workspaceId), label: String(p.group.label == null ? "" : p.group.label) };
						}
					}
					f = f.return;
				}
				return null;
			}

			/** 从菜单 fiber 链上找 MenuOverlay 传入的 items（含各菜单项 id）。 */
			function menuItemsIds(menuEl) {
				var f = fiberOf(menuEl);
				var guard = 0;
				while (f !== null && f !== undefined && guard++ < 30) {
					var p = f.memoizedProps;
					if (p !== null && p !== undefined && Array.isArray(p.items)) {
						var ids = [];
						for (var i = 0; i < p.items.length; i++) ids.push(p.items[i] === null || p.items[i] === undefined ? "" : String(p.items[i].id));
						return ids;
					}
					f = f.return;
				}
				return null;
			}

			function makeIcon(d) {
				var NS = "http://www.w3.org/2000/svg";
				var svg = document.createElementNS(NS, "svg");
				svg.setAttribute("viewBox", "0 0 16 16");
				svg.setAttribute("width", "16");
				svg.setAttribute("height", "16");
				var path = document.createElementNS(NS, "path");
				path.setAttribute("d", d);
				path.setAttribute("fill", "none");
				path.setAttribute("stroke", "currentColor");
				path.setAttribute("stroke-width", "1.3");
				path.setAttribute("stroke-linecap", "round");
				path.setAttribute("stroke-linejoin", "round");
				svg.appendChild(path);
				return svg;
			}

			function closeOpenMenu() {
				try {
					document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
				} catch (e) {}
			}

			function addItem(viewport, template, dangerTemplate, label, iconD, danger, handler) {
				var wrap = template.cloneNode(true);
				wrap.removeAttribute("id");
				var btn = wrap.querySelector("button");
				if (btn === null) return;
				if (danger && dangerTemplate !== null && dangerTemplate !== undefined) {
					var dbtn = dangerTemplate.querySelector("button");
					if (dbtn !== null) btn.setAttribute("class", dbtn.getAttribute("class") == null ? "" : dbtn.getAttribute("class"));
				} else if (danger) {
					btn.style.color = "var(--dsw-alias-state-error-primary)";
				}
				var labelSpan = null;
				var spans = btn.querySelectorAll(":scope > span");
				for (var i = 0; i < spans.length; i++) {
					if (spans[i].children.length === 0) labelSpan = spans[i];
				}
				if (labelSpan !== null) labelSpan.textContent = label;
				else btn.appendChild(document.createTextNode(label));
				var oldSvg = btn.querySelector("svg");
				var icon = makeIcon(iconD);
				if (oldSvg !== null) {
					if (oldSvg.parentNode !== null) oldSvg.parentNode.replaceChild(icon, oldSvg);
				} else {
					btn.insertBefore(icon, btn.firstChild);
				}
				btn.addEventListener("click", function (e) {
					e.stopPropagation();
					e.preventDefault();
					handler();
				});
				viewport.appendChild(wrap);
			}

			/** 优先 div[role="presentation"]，找不到则回退扫描首个"直接子级含按钮"的 div。 */
			function findViewport(menuEl) {
				var viewport = menuEl.querySelector('div[role="presentation"]');
				if (viewport !== null) return viewport;
				var divs = menuEl.querySelectorAll("div");
				for (var i = 0; i < divs.length; i++) {
					var d = divs[i];
					for (var j = 0; j < d.children.length; j++) {
						var child = d.children[j];
						if (child.tagName === "BUTTON" || (child.tagName === "DIV" && child.querySelector("button") !== null)) return d;
					}
				}
				return null;
			}

			function tryInject(menuEl) {
				if (menuEl.getAttribute("data-sdplus") !== null) return;
				var ids = menuItemsIds(menuEl);
				if (ids === null) return;
				/* 0.2.x：菜单项 id 是命名空间格式（如 session.fork/fork），且会话菜单
				   未必含归档项；用包含式分类（会话=同时含 pin 与 fork；工作区=含 delete）。 */
				var joined = "|" + ids.join("|") + "|";
				var isSession = joined.indexOf("pin") !== -1 && joined.indexOf("fork") !== -1;
				var isWorkspace = !isSession && joined.indexOf("delete") !== -1;
				if (!isSession && !isWorkspace) return;
				var row = pendingRow !== null && Date.now() - pendingRow.ts < 2000 ? pendingRow : null;
				if (row === null) return;
				if (isSession && row.kind !== "session") return;
				if (isWorkspace && row.kind !== "workspace") return;
				var viewport = findViewport(menuEl);
				if (viewport === null) return;
				var wraps = [];
				for (var i = 0; i < viewport.children.length; i++) {
					var child = viewport.children[i];
					if (child.tagName === "DIV" && child.querySelector("button") !== null) wraps.push(child);
				}
				if (wraps.length === 0) return;
				menuEl.setAttribute("data-sdplus", "1");
				var dangerTemplate = isWorkspace ? wraps[wraps.length - 1] : null;
				if (isSession) {
					addItem(viewport, wraps[0], null, L.deleteSession, ICONS.trash, true, function () {
						closeOpenMenu();
						confirmDeleteSession(row);
					});
				} else {
					addItem(viewport, wraps[0], dangerTemplate, L.archiveAll, ICONS.archive, false, function () {
						closeOpenMenu();
						confirmArchiveAll(row);
					});
					addItem(viewport, wraps[0], dangerTemplate, L.deleteAll, ICONS.trash, true, function () {
						closeOpenMenu();
						confirmDeleteAll(row);
					});
				}
				console.debug("[dsh-session-delete-plus] injected into", isSession ? "session" : "workspace", "menu");
			}

			function workspaceCounts(workspaceId) {
				try {
					var ws = ctx.get("workspaces");
					if (ws === undefined || ws.list === undefined || typeof ws.list.getSnapshot !== "function") return null;
					var snap = ws.list.getSnapshot();
					var item = snap !== null && snap !== undefined && Array.isArray(snap.items)
						? snap.items.find(function (w) { return w.workspaceId === workspaceId; })
						: undefined;
					if (item === undefined || !Array.isArray(item.sessionIds)) return null;
					var archived = new Set(Array.isArray(snap.archivedSessionIds) ? snap.archivedSessionIds : []);
					var unarchived = 0;
					for (var i = 0; i < item.sessionIds.length; i++) {
						if (!archived.has(item.sessionIds[i])) unarchived += 1;
					}
					return { total: item.sessionIds.length, unarchived: unarchived };
				} catch (e) {
					return null;
				}
			}

			function openConfirm(cfg) {
				if (openModalClose !== null) openModalClose();
				var overlay = document.createElement("div");
				overlay.className = "sdplus-overlay";
				var modal = document.createElement("div");
				modal.className = "sdplus-modal";
				modal.setAttribute("role", "dialog");
				modal.setAttribute("aria-modal", "true");
				var title = document.createElement("div");
				title.className = "sdplus-title";
				title.textContent = cfg.title;
				var body = document.createElement("div");
				body.className = "sdplus-body";
				body.textContent = cfg.body;
				var err = document.createElement("div");
				err.className = "sdplus-error";
				err.setAttribute("role", "alert");
				var footer = document.createElement("div");
				footer.className = "sdplus-footer";
				var btnCancel = document.createElement("button");
				btnCancel.type = "button";
				btnCancel.className = "sdplus-btn";
				btnCancel.textContent = L.cancel;
				var btnOk = document.createElement("button");
				btnOk.type = "button";
				btnOk.className = "sdplus-btn sdplus-btn-primary" + (cfg.danger ? " sdplus-danger" : "");
				btnOk.textContent = cfg.confirm;
				footer.appendChild(btnCancel);
				footer.appendChild(btnOk);
				modal.appendChild(title);
				modal.appendChild(body);
				modal.appendChild(err);
				modal.appendChild(footer);
				overlay.appendChild(modal);
				function close() {
					document.removeEventListener("keydown", onKey);
					if (overlay.parentNode !== null) overlay.parentNode.removeChild(overlay);
					if (openModalClose === close) openModalClose = null;
				}
				function onKey(e) {
					if (e.key === "Escape") close();
				}
				overlay.addEventListener("click", function (e) {
					if (e.target === overlay) close();
				});
				document.addEventListener("keydown", onKey);
				btnCancel.addEventListener("click", close);
				btnOk.addEventListener("click", async function () {
					btnOk.disabled = true;
					btnOk.textContent = L.busy;
					err.textContent = "";
					try {
						var outcome = await cfg.run();
						if (typeof outcome === "string" && outcome !== "") {
							err.textContent = outcome;
							btnOk.disabled = false;
							btnOk.textContent = cfg.confirm;
							return;
						}
						if (outcome !== null && typeof outcome === "object" && typeof outcome.done === "string") {
							body.textContent = outcome.done;
							while (footer.firstChild !== null) footer.removeChild(footer.firstChild);
							var okBtn = document.createElement("button");
							okBtn.type = "button";
							okBtn.className = "sdplus-btn sdplus-btn-primary";
							okBtn.textContent = L.ok;
							okBtn.addEventListener("click", close);
							footer.appendChild(okBtn);
							okBtn.focus();
							return;
						}
						close();
					} catch (e2) {
						err.textContent = e2 !== null && e2 !== undefined && e2.message ? String(e2.message) : String(e2);
						btnOk.disabled = false;
						btnOk.textContent = cfg.confirm;
					}
				});
				openModalClose = close;
				document.body.appendChild(overlay);
				btnOk.focus();
			}

			function errorText(res) {
				if (res === null || res === undefined) return L.errNetwork;
				if (res.code === "live") return L.errLive;
				if (res.code === "missing") return L.errMissing;
				if (res.code === "sandbox-denied") return L.errSandbox + (res.detail ? "\n" + String(res.detail).slice(0, 300) : "");
				if (res.code === "rm-failed" || res.code === "run-error" || res.code === "list-failed") return L.errRm + (res.detail ? "\n" + String(res.detail).slice(0, 300) : "");
				return L.errUnknown + (res.code ? " (" + String(res.code) + ")" : "");
			}

			function confirmDeleteSession(row) {
				openConfirm({
					title: L.delTitle,
					body: L.delBody(row.title),
					confirm: L.deleteSession,
					danger: true,
					run: async function () {
						var res = await callApi("/dsh-session-delete-plus/delete", { sessionId: row.id });
						if (res !== null && res !== undefined && res.ok) return null;
						return errorText(res);
					}
				});
			}

			function confirmArchiveAll(row) {
				var c = workspaceCounts(row.workspaceId);
				openConfirm({
					title: L.archTitle,
					body: c === null ? L.archBody0(row.label) : L.archBody(row.label, c.unarchived),
					confirm: L.archiveAll,
					danger: false,
					run: async function () {
						var res = await callApi("/dsh-session-delete-plus/archive-all", { workspaceId: row.workspaceId });
						if (res === null || res === undefined || !res.ok) return errorText(res);
						return { done: L.archResult(res.archived, (res.failed || []).length) };
					}
				});
			}

			function confirmDeleteAll(row) {
				var c = workspaceCounts(row.workspaceId);
				openConfirm({
					title: L.delAllTitle,
					body: c === null ? L.delAllBody0(row.label) : L.delAllBody(row.label, c.total),
					confirm: L.deleteAll,
					danger: true,
					run: async function () {
						var res = await callApi("/dsh-session-delete-plus/delete-all", { workspaceId: row.workspaceId });
						if (res === null || res === undefined || !res.ok) return errorText(res);
						return { done: L.delAllResult(res.deleted, res.live, (res.failed || []).length) };
					}
				});
			}

			/** 从 treeitem 元素经 fiber 记住目标行（click / contextmenu 共用）。 */
			function rememberRow(rowEl) {
				var target = rowTarget(rowEl);
				if (target !== null) {
					pendingRow = {
						kind: target.kind, id: target.id, workspaceId: target.workspaceId,
						title: target.title, label: target.label, ts: Date.now()
					};
				}
			}

			/* 捕获点击/右键以记住目标行（菜单项点击冒泡到 document 前已完成）。 */
			var onClick = function (e) {
				try {
					var t = e.target;
					if (t === null || t === undefined || typeof t.closest !== "function") return;
					var rowEl = t.closest('[role="treeitem"]');
					if (rowEl === null) return;
					rememberRow(rowEl);
				} catch (err) {
					console.error("[dsh-session-delete-plus] click hook", err);
				}
			};
			document.addEventListener("click", onClick, true);

			/* 0.2.x 右键同样弹菜单，但 contextmenu 不触发 click，需单独记行。 */
			var onCtx = function (e) {
				try {
					var t = e.target;
					if (t === null || t === undefined || typeof t.closest !== "function") return;
					var rowEl = t.closest('[role="treeitem"]');
					if (rowEl === null) return;
					rememberRow(rowEl);
				} catch (err) {
					console.error("[dsh-session-delete-plus] contextmenu hook", err);
				}
			};
			document.addEventListener("contextmenu", onCtx, true);

			var observer = new MutationObserver(function (muts) {
				for (var m = 0; m < muts.length; m++) {
					var added = muts[m].addedNodes;
					for (var n = 0; n < added.length; n++) {
						var node = added[n];
						if (!(node instanceof Element)) continue;
						var menus = node.matches('div[role="menu"]')
							? [node]
							: (typeof node.querySelectorAll === "function" ? Array.from(node.querySelectorAll('div[role="menu"]')) : []);
						for (var k = 0; k < menus.length; k++) {
							try {
								tryInject(menus[k]);
							} catch (err) {
								console.error("[dsh-session-delete-plus] inject", err);
							}
						}
					}
				}
			});
			observer.observe(document.body, { childList: true, subtree: true });

			console.log("[dsh-session-delete-plus] client ready, lang=" + lang);

			ctx.effect(function () {
				return function () {
					document.removeEventListener("click", onClick, true);
					document.removeEventListener("contextmenu", onCtx, true);
					observer.disconnect();
					if (openModalClose !== null) openModalClose();
					if (styleTag.parentNode !== null) styleTag.parentNode.removeChild(styleTag);
				};
			}, "dsh-session-delete-plus client cleanup");
		}

		exports.apply = apply;
		return module.exports;
	}
});
