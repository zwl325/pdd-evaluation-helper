// ==UserScript==
// @name         PDD评价筛选助手
// @namespace    urn:local:pdd:evaluation-helper
// @version      2026-12-02.3
// @description  PDD自动筛选回复与差评举报，支持成功计数、无条件按星级举报、可编辑文案、台账及可拖拽折叠面板。
// @author       zwl325
// @homepageURL  https://github.com/zwl325/pdd-evaluation-helper
// @supportURL   https://github.com/zwl325/pdd-evaluation-helper/issues
// @updateURL    https://raw.githubusercontent.com/zwl325/pdd-evaluation-helper/main/pdd-evaluation-filter.meta.js
// @downloadURL  https://raw.githubusercontent.com/zwl325/pdd-evaluation-helper/main/pdd-evaluation-filter.user.js
// @match        https://mms.pinduoduo.com/*
// @icon         data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23e02e24'/%3E%3Cpath d='m16 5 3.4 7 7.6 1.1-5.5 5.4 1.3 7.5-6.8-3.6L9.2 26l1.3-7.5L5 13.1l7.6-1.1z' fill='white'/%3E%3C/svg%3E
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // 单文件便于安装；模块只通过明确接口协作。后续业务模块可复用 DOM / Wait。
  // 定位依据：原点击清单（2026-10-12）及举报定位元素.txt（2026-10-14），非实时DOM。
  const Config = Object.freeze({
    version: '2026-12-02.3',
    channel: 'public',
    branch: 'main',
    publicScriptUrl: 'https://raw.githubusercontent.com/zwl325/pdd-evaluation-helper/main/pdd-evaluation-filter.user.js',
    publicReleaseUrl: 'https://github.com/zwl325/pdd-evaluation-helper/releases/latest',
    baseVersion: '2026-10-16.1',
    host: 'mms.pinduoduo.com',
    rootSelector: '#mf-mms-goods-container',
    filterSelector: 'div[class*="evaluation_search_btn"]',
    checkedClassFragment: 'btn_checked',
    targets: Object.freeze(['4星', '5星', '未回复']),
    conflictingLabels: Object.freeze(['1星', '2星', '3星', '已回复']),
    actionTimeoutMs: 20000,
    stableMs: 300,
    pollMs: 250,
    refreshMs: 2500,
    debounceMs: 400,
    panelId: 'pdd-evaluation-helper-panel',
    apiName: 'PDDEvaluationHelper',
    evaluationUrl: 'https://mms.pinduoduo.com/goods/evaluation/index?msfrom=mms_sidenav',
    resultTimeoutMs: 45000,
    resultStableMs: 800,
    residualLoadingStableMs: 1800,
    submissionTimeoutMs: 30000,
    retryAttempts: 3,
    modalAttempts: 2,
    retryDelayMs: 800,
    maxPages: 10000,
    pendingKey: 'pdd-evaluation-helper:pending:v1',
    journalKey: 'pdd-evaluation-helper:submissions:v1',
    replyDatabase: 'pdd-evaluation-helper:submissions',
    batchKey: 'pdd-evaluation-helper:last-batch:v1',
    panelKey: 'pdd-evaluation-helper:panel:v1',
    reportJournalKey: 'pdd-evaluation-helper:reports:v1',
    reportDatabase: 'pdd-evaluation-helper:reports',
    reportBatchKey: 'pdd-evaluation-helper:last-report-batch:v1',
    unconditionalBatchKey: 'pdd-evaluation-helper:last-unconditional-report-batch:v1',
    unconditionalReportDatabase: 'pdd-evaluation-helper:unconditional-report-diagnostics',
    unconditionalReportTarget: 30,
    historicalReportPages: 3,
    templatesKey: 'pdd-evaluation-helper:templates:v1',
    lockName: 'pdd-evaluation-helper:batch:v1',
    reportStars: Object.freeze(['1星', '2星', '3星']),
    reasonDisabledStableMs: 1200,
    reportContent: '该用户未填写文字评价',
    reportReason: '同行恶意差评',
    reportText: '平台审核组：\n近期店铺出现多个异常评价，经数据核查，存在以下可疑特征：\n\n1. 账号共性：头像简单或使用随机数字 ID。\n2. 行为异常：均直接购买，平均停留不足5分钟。\n3. 评价异常：差评均反映商品质量差。\n4. 物流正常：每24小时有物流更新，仍投诉物流慢。\n5. 关联特征：每逢大促集中出现中差评，请明察，还店铺清白。\n6. 我愿意退换货，但该同行拒绝，并以差评要挟，谋取不正当利益，影响公平竞争，请严查！',
    replyPattern: /^该用户觉得商品很好(?:，给出了[45]星好评)?$/,
    replyText: '小店每天最开心的事莫过于看到亲的好评，亲的好评就像是清泉一样滋润我们的心田，小店会更加的珍惜亲的好评，不断的改进自己，完善自己，力求让小店的服务做得更好，店铺做得更大，也是为了让亲能够更好的买到自己的喜欢的宝贝。你的好评就是对我们最大的肯定和鼓励，希望亲再次关顾我们的店铺，检验小店的进步。',
    selectors: Object.freeze({
      form: '#evaluationSearchId form',
      goods: '#goodsId input',
      table: '[data-testid="beast-core-table"]',
      group: '[data-testid="beast-core-table-middle-tbody"]',
      row: '[data-testid="beast-core-table-body-tr"]',
      content: '[class*="logic_reviewWrapper"]',
      time: '[class*="logic_replyTime"]',
      pagination: '[data-testid="beast-core-pagination"]',
      activePage: '[class*="PGT_pagerItemActive"], [aria-current="page"]',
      total: '[class*="PGT_totalText"]',
      modal: '[data-testid="beast-core-modal-inner"]',
      modalTitle: '[class*="MDL_header"]',
      replyInput: 'textarea[data-testid="beast-core-textArea-htmlInput"]',
      replyButton: 'button[data-tracking-click-viewid="reply_btn"]',
      reportLink: '[data-tracking-click-viewid="report"] a',
      reportReason: '#reportType label[data-testid="beast-core-radio"]',
      reportInput: '#describesNegativeReview textarea[data-testid="beast-core-textArea-htmlInput"]',
      reportButton: 'button[data-tracking-viewid="new_confirm_report_btn"]',
      reportDetail: '.comment-content .detail',
      loading: '[aria-busy="true"], [data-testid="beast-core-loading"], [class*="LOA_loading"]',
    }),
  });

  if (location.hostname !== Config.host || window.top !== window.self) return;
  // 重复注入只保留一个面板、一组监听和一个执行锁。
  if (Object.prototype.hasOwnProperty.call(window, Config.apiName)) return;

  class HelperError extends Error {
    constructor(code, message, options) {
      super(message, options);
      this.name = 'PDDEvaluationHelperError';
      this.code = code;
    }
  }

  const Timing = (() => {
    function snapshot() {
      // 等待由代码统一管理；旧版保存的standard配置不再影响新批次。
      return { profile: 'automatic', actionTimeoutMs: Config.actionTimeoutMs,
        resultTimeoutMs: Config.resultTimeoutMs, submissionTimeoutMs: Config.submissionTimeoutMs };
    }
    return Object.freeze({ snapshot });
  })();

  const DOM = (() => {
    const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
    const text = (element) => (element.innerText || '').trim();

    function visible(element) {
      if (!element?.isConnected) return false;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      for (let current = element; current; current = current.parentElement) {
        const style = getComputedStyle(current);
        if (current.hidden || style.display === 'none' ||
            style.visibility === 'hidden' || style.visibility === 'collapse' ||
            style.opacity === '0') return false;
      }
      return true;
    }

    function enabled(element) {
      return !element.disabled &&
        !element.closest('[disabled], [aria-disabled="true"], [inert]') &&
        !/disabled/i.test(element.getAttribute('class') || '') &&
        getComputedStyle(element).pointerEvents !== 'none';
    }

    const selected = (element) =>
      (element.getAttribute('class') || '').includes(Config.checkedClassFragment);

    function root() {
      const roots = all(Config.rootSelector).filter(visible);
      if (roots.length > 1) {
        throw new HelperError('AMBIGUOUS_ROOT', `评价容器不唯一：找到 ${roots.length} 个可见容器。`);
      }
      return roots[0] || null;
    }

    function resolve(label, container = root()) {
      if (!container) return null;
      const matches = all(Config.filterSelector, container)
        .filter((element) => visible(element) && text(element) === label);
      if (matches.length > 1) {
        throw new HelperError('AMBIGUOUS_TARGET', `“${label}”不唯一：找到 ${matches.length} 个可见目标，已停止。`);
      }
      return matches[0] || null;
    }

    // 返回普通数据，不把DOM引用暴露给调用者，也不缓存页面重绘前的元素。
    function snapshot() {
      let container;
      try {
        container = root();
      } catch (error) {
        return { ready: false, pageFound: false, error: error.message, targets: [], otherSelected: [] };
      }
      const targets = Config.targets.map((label) => {
        try {
          const element = resolve(label, container);
          return {
            label,
            found: Boolean(element),
            selected: Boolean(element && selected(element)),
            enabled: Boolean(element && enabled(element)),
            error: element ? '' : '未找到可见目标',
          };
        } catch (error) {
          return { label, found: false, selected: false, enabled: false, error: error.message };
        }
      });
      const otherSelected = container
        ? [...new Set(all(Config.filterSelector, container)
          .filter((element) => visible(element) && selected(element))
          .map(text).filter((label) => Config.conflictingLabels.includes(label)))]
        : [];
      return {
        pageFound: Boolean(container),
        ready: targets.every((target) => target.found && (target.enabled || target.selected)),
        error: '',
        targets,
        otherSelected,
      };
    }

    return Object.freeze({ visible, enabled, selected, root, resolve, snapshot });
  })();

  const Wait = (() => {
    // Observer负责DOM变化，轮询补足祖先样式、URL等没有直接mutation的状态。
    // 每次等待都有超时；结束、异常、取消都会清理observer和timer。
    function until(probe, { signal, guard, description, timeoutMs = Config.actionTimeoutMs,
      stableMs = Config.stableMs, retryCodes = [], timing, progress, onWait, extension = 'progress',
      extensionCapMs = 0 }) {
      const policy = timing || Timing.snapshot();
      timeoutMs = timeoutMs === Config.resultTimeoutMs ? policy.resultTimeoutMs
        : timeoutMs === Config.submissionTimeoutMs ? policy.submissionTimeoutMs
        : timeoutMs === Config.actionTimeoutMs ? policy.actionTimeoutMs : timeoutMs;
      // extension：none不延长；once最多延长一次且受extensionCapMs限制；progress按进展续期。
      const maxTimeoutMs = extension === 'none' || !progress ? timeoutMs
        : extension === 'once' ? Math.min(timeoutMs * 2, timeoutMs + Math.max(0, extensionCapMs))
          : timeoutMs * 2;
      return new Promise((resolve, reject) => {
        let settled = false;
        let stableSince = null;
        let intervalId;
        let timeoutId;
        let lastTransientError;
        const started = performance.now();
        let lastCheck = -Infinity;
        let lastNotice = -Infinity;
        let lastProgressAt = started;
        let progressSignature;
        let progressValue;
        let extended = false;
        let extensions = 0;
        const observer = new MutationObserver(check);

        function finish(error, value) {
          if (settled) return;
          settled = true;
          observer.disconnect();
          clearInterval(intervalId);
          clearTimeout(timeoutId);
          signal?.removeEventListener('abort', onAbort);
          if (error) reject(error);
          else resolve(value);
        }

        function onAbort() {
          finish(new HelperError('CANCELLED', '操作已停止；已提交的操作无法撤销，已经选中的条件保留。'));
        }

        function check() {
          if (settled) return;
          const now = performance.now();
          if (now - lastCheck < Config.pollMs) return;
          lastCheck = now;
          try {
            if (signal?.aborted) return onAbort();
            guard?.();
            if (progress) {
              progressValue = progress();
              const current = JSON.stringify(progressValue);
              if (progressSignature !== undefined && current !== progressSignature) lastProgressAt = now;
              progressSignature = current;
            }
            if (onWait && now - lastNotice >= 2500) {
              lastNotice = now;
              onWait({ description, elapsedMs: Math.round(now - started), timeoutMs, maxTimeoutMs,
                extended, extension, observed: progressValue });
            }
            const value = probe();
            lastTransientError = null;
            if (!value) {
              stableSince = null;
              return;
            }
            stableSince ??= performance.now();
            if (performance.now() - stableSince >= stableMs) finish(null, value);
          } catch (error) {
            if (!retryCodes.includes(error.code)) return finish(error);
            stableSince = null;
            lastTransientError = error;
          }
        }

        if (signal?.aborted) {
          onAbort();
          return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'disabled', 'aria-disabled', 'inert'],
        });
        intervalId = setInterval(check, Config.pollMs);
        function deadline() {
          const now = performance.now();
          const remaining = Math.min(started + maxTimeoutMs, lastProgressAt + timeoutMs) - now;
          const allowed = extension !== 'none' && (extension !== 'once' || extensions < 1);
          if (allowed && lastProgressAt > started && remaining > 0) {
            extensions++;
            extended = true;
            timeoutId = setTimeout(deadline, remaining);
            return;
          }
          const error = lastTransientError ||
            new HelperError('TIMEOUT', `${description}超时；已保存当前步骤诊断。`);
          error.details = { ...(error.details || {}), wait: { description,
            elapsedMs: Math.round(now - started), timeoutMs, maxTimeoutMs, extended, extension,
            observed: progressValue } };
          finish(error);
        }
        timeoutId = setTimeout(deadline, timeoutMs);
        check();
      });
    }
    return Object.freeze({ until });
  })();

  const Recovery = (() => {
    const protectedStatuses = ['submitting', 'submitted_unverified', 'confirmed', 'skipped_report_rejected'];
    function guard(options, previousError) {
      try { options.guard?.(); }
      catch (error) {
        // 同一种保护错误保留等待现场，避免急停的二次核验覆盖弹框诊断。
        if (previousError?.code && previousError.code === error.code) throw previousError;
        throw error;
      }
    }
    function notice(options, value) {
      const event = { ...value, at: new Date().toISOString() };
      options.onRecovery?.(event);
      if (value.state === 'retrying') Actions.update({ tone: 'info',
        message: `${value.label}：第${value.attempt}次未完成，准备第${value.nextAttempt}/${value.maxAttempts}次尝试。` });
    }
    function pause(ms, options) {
      options.guard?.();
      return new Promise((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer);
          options.signal?.removeEventListener('abort', abort);
          reject(new HelperError('CANCELLED', '操作已停止，取消后续重试。'));
        };
        const timer = setTimeout(() => {
          options.signal?.removeEventListener('abort', abort);
          try { options.guard?.(); resolve(); } catch (error) { reject(error); }
        }, ms);
        if (options.signal?.aborted) abort();
        else options.signal?.addEventListener('abort', abort, { once: true });
      });
    }
    async function run(label, action, options, { attempts = Config.retryAttempts,
      retryWhen = error => error.code === 'TIMEOUT', recover } = {}) {
      for (let attempt = 1; attempt <= attempts; attempt++) {
        options.guard?.();
        try { return await action(attempt); }
        catch (error) {
          guard(options, error); // 急停、页面或筛选变化优先，绝不能变成重试。
          if (!retryWhen(error)) throw error;
          const exhausted = attempt === attempts;
          const detail = { label, attempt, maxAttempts: attempts, errorCode: error.code,
            state: exhausted ? 'exhausted' : 'retrying', ...(!exhausted ? { nextAttempt: attempt + 1 } : {}) };
          error.details = { ...(error.details || {}), recovery: detail };
          notice(options, detail);
          if (exhausted) throw error;
          await recover?.(error, attempt);
          await pause(Config.retryDelayMs * attempt, options);
        }
      }
    }
    async function filter(label, selected, options) {
      let clicked = false;
      await run(`设置“${label}”${selected ? '选中' : '取消'}`, async () => {
        await Wait.until(() => {
          const current = DOM.resolve(label);
          return current && (DOM.selected(current) === selected || DOM.enabled(current));
        }, { ...options, stableMs: 0, description: `等待“${label}”筛选可操作`,
          progress: () => ReviewDOM.startupState([label]) });
        options.guard?.();
        const current = DOM.resolve(label);
        if (!current) throw new HelperError('TARGET_DISAPPEARED', `“${label}”在操作前消失。`);
        if (DOM.selected(current) !== selected) {
          if (!DOM.enabled(current)) throw new HelperError('DISABLED_TARGET', `“${label}”暂不可点击。`);
          current.click();
          clicked = true;
        }
        await Wait.until(() => {
          const value = DOM.resolve(label);
          return value && DOM.selected(value) === selected;
        }, { ...options, description: `核验“${label}”${selected ? '已选中' : '已取消'}` });
      }, options, { retryWhen: error => ['TIMEOUT', 'TARGET_DISAPPEARED', 'DISABLED_TARGET'].includes(error.code) });
      return { label, action: clicked ? 'clicked' : 'already-selected' };
    }
    function capture(options, modal) {
      const scope = options.recoveryScope;
      if (!scope) return;
      if (scope.modal && scope.modal !== modal) {
        throw new HelperError('RECOVERY_MODAL_CHANGED', '操作期间弹框被替换，需核查后重新运行。');
      }
      scope.modal = modal;
    }
    async function closeOwned(scope, options) {
      options.guard?.();
      const modals = ReviewDOM.modals();
      if (!modals.length) return;
      if (modals.length !== 1 || modals[0] !== scope.modal ||
          ReviewDOM.text(modals[0].querySelector(Config.selectors.modalTitle)) !== scope.title) {
        throw new HelperError('RECOVERY_MODAL_UNOWNED', '当前弹框无法确认为本次打开的弹框，未自动关闭。');
      }
      const modal = modals[0];
      const cancel = () => {
        const candidates = ReviewDOM.all('button, [role="button"]', modal)
          .filter(element => DOM.visible(element) && ReviewDOM.text(element) === '取消');
        if (candidates.length > 1) throw new HelperError('DOM_NOT_UNIQUE', '恢复弹框时取消按钮不唯一。');
        return candidates[0];
      };
      await Wait.until(() => {
        if (ReviewDOM.modals().length !== 1 || ReviewDOM.modals()[0] !== modal) {
          throw new HelperError('RECOVERY_MODAL_CHANGED', '恢复期间弹框改变，未继续点击。');
        }
        const button = cancel();
        return button && DOM.enabled(button);
      }, { ...options, description: '等待本次未提交弹框的取消按钮' });
      options.guard?.();
      cancel().click();
      await Wait.until(() => {
        const current = ReviewDOM.modals();
        if (current.some(element => element !== modal)) {
          throw new HelperError('RECOVERY_MODAL_CHANGED', '取消后出现其他弹框，未继续执行。');
        }
        return !current.length;
      }, { ...options, description: '等待本次未提交弹框关闭' });
    }
    async function close(scope, options) {
      try { return await closeOwned(scope, options); }
      catch (error) {
        if (error.code !== 'TIMEOUT') throw error;
        throw Object.assign(new HelperError('RECOVERY_CLOSE_FAILED',
          '本次弹框未能关闭，已保留现场；请关闭弹框后重新运行。'), { details: error.details });
      }
    }
    const recordRetryable = error => ['TIMEOUT', 'REPORT_REASON_UNAVAILABLE', 'REPORT_MODAL_NOT_READY',
      'INPUT_DISABLED', 'REPLY_NOT_READY', 'REPORT_NOT_READY'].includes(error.code) &&
      !(error.details?.reasonCount > 1);
    async function record(rec, options, report, submit) {
      let scope;
      const label = `${report ? '举报' : '回复'}弹框准备（订单${rec.order}）`;
      const retryWhen = error => !protectedStatuses.includes(rec.status) && recordRetryable(error);
      // 入口等待在整个单条准备过程共享预算，不能被弹框重试再次放大。
      const entryBudget = { remainingMs: (options.timing || Timing.snapshot()).actionTimeoutMs };
      try {
        return await run(label, () => {
          scope = { modal: null, title: report ? '举报该评价' : '快捷回复' };
          return submit({ ...options, recoveryScope: scope, entryBudget });
        }, options, { attempts: Config.modalAttempts, retryWhen,
          recover: () => close(scope, options) });
      } catch (error) {
        if (error.code !== 'REPORT_DAILY_LIMIT_REACHED') guard(options, error);
        if ((report ? ReportEntry : ReplyEntry).isLocalFailure(error) && !protectedStatuses.includes(rec.status)) {
          // 仅隔离明确未点击入口的失败；身份、筛选或未知弹框问题继续交给上层保护。
          if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '入口等待后出现弹框，需核验现场。');
          await Results.stable(options);
          options.guard?.();
          if (report) ReportDOM.current(rec, rec.star);
          else ReplyEntry.current(rec);
          if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '隔离入口失败前出现弹框，需核验现场。');
          rec.status = report ? 'skipped_report_entry_failure' : 'skipped_reply_entry_failure';
          rec.error = { code: error.code, message: error.message, details: error.details };
          notice(options, { state: 'skipped', label: `${report ? '举报' : '回复'}入口等待`,
            order: rec.order, errorCode: error.code });
          Actions.update({ tone: 'info', message: `本条${report ? '举报' : '回复'}入口等待后仍不可用，未提交，已记录并跳过，继续其他评价。` });
          return;
        }
        if (error.code === 'REPORT_REASON_DISABLED') {
          await close(scope, options);
          rec.status = 'skipped_pre_submit_failure';
          rec.error = { code: error.code, message: error.message, details: error.details };
          notice(options, { state: 'skipped', label, order: rec.order, errorCode: error.code });
          options.onReportReasonDisabled?.(rec, error);
          return;
        }
        if (!retryWhen(error)) {
          // 平台上限不是临时故障：关闭本次未提交弹框后整批停止，不重开、不换下一条。
          if (error.code === 'REPORT_DAILY_LIMIT_REACHED') {
            rec.error = { code: error.code, message: error.message, details: error.details };
            if (!protectedStatuses.includes(rec.status)) {
              rec.status = 'stopped_daily_limit';
              try { await close(scope, { ...options, guard: options.guardContext }); }
              catch { /* 关闭失败保留现场以及上限结论。 */ }
            }
          }
          throw error;
        }
        await close(scope, options);
        rec.status = 'skipped_pre_submit_failure';
        rec.error = { code: error.code, message: error.message, details: error.details };
        notice(options, { state: 'skipped', label, order: rec.order, errorCode: error.code });
        Actions.update({ tone: 'info', message: '本条提交前准备重试后仍未完成，已记录并跳过，继续其他评价。' });
      }
    }
    return Object.freeze({ run, filter, capture, record });
  })();

  const Actions = (() => {
    let active = null;
    let status = { busy: false, taskMode: 'reply', tone: 'info', message: '设置参数后点击“一键运行”。' };
    const listeners = new Set();

    function notify(next) {
      status = { ...status, ...next };
      // 面板属于观察者；展示异常不能中断提交状态机或阻止 finally 释放运行锁。
      for (const listener of listeners) {
        try { listener(); } catch (error) {
          console.warn('[PDD评价筛选助手] 面板刷新失败', error.code || error.name);
        }
      }
    }

    function subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }

    async function run(labels, checkConflicts = false, borrowedJob = null) {
      if (active && active !== borrowedJob) throw new HelperError('BUSY', '已有操作正在执行，请等待完成。');
      if (!Array.isArray(labels) || !labels.length ||
          labels.some((label) => !Config.targets.includes(label))) {
        throw new HelperError('INVALID_TARGET', '仅支持4星、5星、未回复。');
      }

      const job = borrowedJob || { controller: new AbortController(), url: location.href };
      const options = job.options || {
        signal: job.controller.signal,
        guard: () => {
          if (location.href !== job.url) {
            throw new HelperError('PAGE_CHANGED', '页面地址已变化，操作停止；请在当前评价页重新执行。');
          }
        },
      };
      active = job;
      const results = [];

      try {
        notify({ busy: true, ...(!borrowedJob ? { taskMode: 'reply' } : {}),
          tone: 'info', message: '正在确认评价页及三个筛选目标…' });
        await Wait.until(() => {
          const container = DOM.root();
          if (!container) return false;
          // 三项构成评价页特征；不在只有相似单个文字的其他页面上点击。
          return Config.targets.every((label) => Boolean(DOM.resolve(label, container)));
        }, { ...options, description: '等待评价筛选区域' });

        for (const label of [...new Set(labels)]) {
          notify({ message: `正在选择“${label}”…` });
          results.push(await Recovery.filter(label, true, options));
        }

        // 后续点击可能改变前面的筛选；因此最终需要联合核验。
        await Wait.until(() => {
          const container = DOM.root();
          if (!container) return false;
          return labels.every((label) => {
            const element = DOM.resolve(label, container);
            return element && DOM.selected(element);
          });
        }, { ...options, description: `最终联合核验（${labels.join('、')}）；条件可能互斥或被重置` });

        const finalState = DOM.snapshot();
        if (checkConflicts && finalState.otherSelected.length) {
          throw new HelperError('CONFLICTING_FILTERS',
            `三项已选中，但同时存在其他筛选：${finalState.otherSelected.join('、')}。请手动核查并清除冲突条件。`);
        }
        const clicked = results.filter((result) => result.action === 'clicked').length;
        const message = `${labels.join('、')}已核验选中。点击 ${clicked} 项，跳过已选 ${results.length - clicked} 项。`;
        notify({ tone: 'success', message });
        return { ok: true, results, state: finalState };
      } catch (error) {
        notify({ tone: error.code === 'CANCELLED' ? 'info' : 'error', message: error.message });
        console.warn('[PDD评价筛选助手]', error.code || error.name, error.message);
        throw error;
      } finally {
        // 用户暂停只停止未来动作；不撤销已成功完成的筛选。
        if (!borrowedJob) {
          active = null;
          notify({ busy: false });
        }
      }
    }

    async function runTask(execute, taskMode = 'reply') {
      if (active) throw new HelperError('BUSY', '已有操作正在执行。');
      const job = { controller: new AbortController(), url: location.href };
      job.options = {
        signal: job.controller.signal,
        timing: Timing.snapshot(),
        guard: () => {
          if (job.controller.signal.aborted) throw new HelperError('CANCELLED', '批次已停止，已提交的操作无法撤销。');
          if (location.href !== job.url) throw new HelperError('PAGE_CHANGED', '页面地址已改变，批次停止。');
        },
      };
      active = job;
      try {
        notify({ busy: true, taskMode, tone: 'info', message: '正在启动批次…' });
        return await execute(job);
      } catch (error) {
        notify({ tone: error.code === 'CANCELLED' ? 'info' : 'error', message: error.message });
        throw error;
      } finally {
        active = null;
        notify({ busy: false });
      }
    }

    function cancel() {
      if (!active) return false;
      active.controller.abort();
      return true;
    }

    return Object.freeze({
      select: (label) => run([label]),
      selectAll: () => run(Config.targets, true),
      selectForBatch: (job) => run(Config.targets, true, job),
      runTask,
      update: notify,
      cancel,
      cancelIfPageChanged: () => {
        if (active && location.href !== active.url) cancel();
      },
      subscribe,
      status: () => ({ ...status }),
    });
  })();

  const ReviewTime = (() => {
    const format = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/;
    const sectionLabel = /^(追评|追加评价|商家回复)[：:]?$/;
    function role(element, wrapper) {
      // 原始正文仍按交接约定取firstElementChild；正文里的样式节点不用于身份。
      const content = wrapper.firstElementChild;
      if (element === content || content?.contains(element)) return 'inside_content';
      for (let parent = element.parentElement; parent && parent !== wrapper; parent = parent.parentElement) {
        if (/(?:^|\s)logic_replyWrapper(?:_|$|\s)/.test(parent.className)) return 'merchant_reply';
        // 追评容器不一定有独立可见标签；按现场诊断中的类名归属排除其时间。
        if (/(?:^|\s)logic_appendWrapper(?:_|$|\s)/.test(parent.className)) return 'additional_review';
        const label = parent.firstElementChild;
        if (label && !label.contains(element) && DOM.visible(label)) {
          const match = sectionLabel.exec((label.innerText || '').trim());
          if (match) return match[1] === '商家回复' ? 'merchant_reply' : 'additional_review';
        }
      }
      return 'original_candidate';
    }
    function path(element, wrapper) {
      const parts = [];
      for (let node = element; node && node !== wrapper; node = node.parentElement) {
        parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${
          [...node.parentElement.children].indexOf(node) + 1})`);
      }
      return parts.join(' > ');
    }
    function read(wrapper, identity) {
      const nodes = [...wrapper.querySelectorAll(Config.selectors.time)];
      const candidates = nodes.filter(DOM.visible).map(element => {
        const rawText = element.innerText || '';
        const value = rawText.trim();
        return { text: rawText, value, valid: format.test(value), role: role(element, wrapper),
          path: path(element, wrapper), tag: element.tagName.toLowerCase(),
          className: String(element.className), parentClass: String(element.parentElement.className) };
      });
      const primary = candidates.filter(candidate => candidate.role === 'original_candidate');
      const values = [...new Set(primary.map(candidate => candidate.value))];
      const diagnostics = { stage: 'record_identity', field: 'time', ...identity,
        selector: Config.selectors.time, candidateCount: nodes.length, visibleCount: candidates.length,
        primaryCount: primary.length, ignoredCount: candidates.length - primary.length,
        candidates, values, selectedTime: null, source: null, issue: '' };
      let code, message;
      if (!primary.length) {
        code = 'RECORD_TIME_MISSING';
        message = '原始评价时间未找到；候选节点已保存到本机台账。';
        diagnostics.issue = 'no_original_time';
      } else if (primary.some(candidate => !candidate.valid)) {
        code = 'INCOMPLETE_RECORD';
        message = '原始评价时间格式不可确认；候选文本已保存到本机台账。';
        diagnostics.issue = 'invalid_time_text';
      } else if (values.length !== 1) {
        code = 'RECORD_TIME_AMBIGUOUS';
        message = `原始评价时间有${values.length}个不同值，无法确认归属；候选节点已保存到本机台账。`;
        diagnostics.issue = 'different_original_times';
      }
      if (code) throw Object.assign(new HelperError(code, message), { details: diagnostics });
      diagnostics.selectedTime = values[0];
      diagnostics.source = primary.length === 1 ? 'single_original_time' : 'same_value_duplicates';
      return { value: values[0], diagnostics };
    }
    return Object.freeze({ read });
  })();

  const ReviewPagination = (() => {
    const all = (selector, root = DOM.root() || document) => [...root.querySelectorAll(selector)];
    const text = element => (element.innerText || '').trim();
    function diagnostics(issue = '') {
      const containers = all(Config.selectors.pagination);
      return { stage: 'pagination', issue, observedAt: new Date().toISOString(),
        selector: Config.selectors.pagination, activeSelector: Config.selectors.activePage,
        candidateCount: containers.length, visibleCount: containers.filter(DOM.visible).length,
        containers: containers.slice(0, 4).map(element => ({
          visible: DOM.visible(element), className: String(element.className),
          dataStatus: element.getAttribute('data-status'),
          activeCandidates: all(Config.selectors.activePage, element).slice(0, 20).map(candidate => ({
            visible: DOM.visible(candidate), text: text(candidate), className: String(candidate.className),
            ariaCurrent: candidate.getAttribute('aria-current') })),
          outerHTML: element.outerHTML.slice(0, 16000),
        })) };
    }
    function fail(code, message, issue) {
      throw Object.assign(new HelperError(code, message), { details: diagnostics(issue) });
    }
    function read() {
      const found = all(Config.selectors.pagination).filter(DOM.visible);
      if (!found.length) return { number: 1, total: null, next: null, prev: null, source: 'no_paginator', size: null };
      if (found.length !== 1) fail('PAGE_AMBIGUOUS', '评价分页器不唯一，已停止。', 'multiple_paginators');
      const pagination = found[0];
      const active = all(Config.selectors.activePage, pagination).filter(DOM.visible);
      if (active.length > 1) fail('PAGE_AMBIGUOUS', '当前页码存在多个可见标记，已停止。', 'multiple_active_markers');
      const activeText = active.length ? text(active[0]) : '';
      const markerNumber = activeText && /^[1-9]\d*$/.test(activeText) ? Number(activeText) : null;
      if (active.length && !Number.isSafeInteger(markerNumber)) {
        fail('PAGE_UNREADABLE', '当前高亮页码不可读取，已停止。', 'invalid_active_marker');
      }
      // 交接历史分页DOM：data-status="beast-core-pagination-10-1"（每页条数-当前页）。
      // 仅接受该完整格式；有高亮页码时必须一致，不推测第一页或借用跳页输入框。
      const rawStatus = pagination.getAttribute('data-status') || '';
      const status = /^beast-core-pagination-([1-9]\d*)-([1-9]\d*)$/.exec(rawStatus);
      const size = status ? Number(status[1]) : null;
      const statusNumber = status ? Number(status[2]) : null;
      if (rawStatus.startsWith('beast-core-pagination-') &&
          (!status || !Number.isSafeInteger(size) || !Number.isSafeInteger(statusNumber))) {
        fail('PAGE_UNREADABLE', '分页组件状态中的条数或页码不可确认，已停止。', 'invalid_component_status');
      }
      if (markerNumber !== null && statusNumber !== null && markerNumber !== statusNumber) {
        fail('PAGE_AMBIGUOUS', '高亮页码与分页组件状态不一致，已停止。', 'conflicting_page_evidence');
      }
      const number = markerNumber ?? statusNumber;
      if (number === null) {
        fail('PAGE_UNREADABLE', '当前页码无可见标记且分页组件状态不可读取，已停止。', 'missing_page_evidence');
      }
      const totals = all(Config.selectors.total, pagination).filter(DOM.visible);
      if (totals.length > 1) fail('PAGE_AMBIGUOUS', '分页结果总数不唯一，已停止。', 'multiple_totals');
      const totalMatch = totals.length && /共(?:有)?\s*([\d,]+)\s*条/.exec(text(totals[0]));
      const total = totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : null;
      if (total !== null && (!Number.isSafeInteger(total) || total < 0 ||
          size !== null && number > Math.max(1, Math.ceil(total / size)))) {
        fail('PAGE_UNREADABLE', '分页页码或总数超出可确认范围，已停止。', 'page_out_of_range');
      }
      const arrow = direction => {
        const elements = all(`[data-testid="beast-core-pagination-${direction}"]`, pagination).filter(DOM.visible);
        if (elements.length > 1) fail('PAGE_AMBIGUOUS', '分页方向按钮不唯一，已停止。', `multiple_${direction}_buttons`);
        return elements[0] || null;
      };
      return { number, total, next: arrow('next'), prev: arrow('prev'), size,
        source: markerNumber !== null ? statusNumber !== null ? 'active_marker_and_component_status'
          : 'active_marker' : 'component_status' };
    }
    return Object.freeze({ read, diagnostics });
  })();

  const ReviewDOM = (() => {
    const all = (selector, root = document) => [...root.querySelectorAll(selector)];
    const text = (element) => (element?.innerText || '').trim();
    function one(selector, label, root = document, optional = false) {
      const found = all(selector, root).filter(DOM.visible);
      if (found.length === 0 && optional) return null;
      if (found.length !== 1) throw new HelperError('DOM_NOT_UNIQUE', `${label}：找到${found.length}个可见目标。`);
      return found[0];
    }
    function shopLabel() {
      // 仅作台账备注；读不到、重名或页头结构变化都不限制运行。
      const body = document.body.innerText;
      const end = body.indexOf('后台首页');
      const lines = (end >= 0 ? body.slice(0, end) : '').split('\n').map(line => line.trim()).filter(Boolean);
      const names = [...new Set(lines.filter(line =>
        !/[：:]/.test(line) && lines.some(other => other.startsWith(`${line}：`) || other.startsWith(`${line}:`))))];
      return names.length === 1 ? names[0] : '';
    }
    const form = (optional = false) => one(Config.selectors.form, '评价查询表单', DOM.root() || document, optional);
    const goods = () => one(Config.selectors.goods, '商品ID输入框', form());
    function queryButton() {
      const matches = all('button', form()).filter(element => DOM.visible(element) && text(element) === '查询');
      if (matches.length !== 1) throw new HelperError('DOM_NOT_UNIQUE', '查询按钮不唯一。');
      return matches[0];
    }
    function startupState(labels = []) {
      const roots = all(Config.rootSelector).filter(DOM.visible);
      const root = roots.length === 1 ? roots[0] : null;
      const forms = root ? all(Config.selectors.form, root).filter(DOM.visible) : [];
      const current = forms.length === 1 ? forms[0] : null;
      const goodsInputs = current ? all(Config.selectors.goods, current).filter(DOM.visible) : [];
      const buttons = current ? all('button', current).filter(el => DOM.visible(el) && text(el) === '查询') : [];
      const targets = labels.map(label => {
        const values = root ? all(Config.filterSelector, root).filter(el => DOM.visible(el) && text(el) === label) : [];
        return { label, count: values.length,
          selected: values.length === 1 && DOM.selected(values[0]),
          enabled: values.length === 1 && DOM.enabled(values[0]) };
      });
      return { rootCount: roots.length, formCount: forms.length, goodsCount: goodsInputs.length,
        goodsEnabled: goodsInputs.length === 1 && DOM.enabled(goodsInputs[0]) && !goodsInputs[0].readOnly,
        queryCount: buttons.length, queryEnabled: buttons.length === 1 && DOM.enabled(buttons[0]),
        targets, tableCount: root ? all(Config.selectors.table, root).filter(DOM.visible).length : 0 };
    }
    function startupReady(state) {
      return state.rootCount === 1 && state.formCount === 1 && state.goodsCount === 1 && state.goodsEnabled &&
        state.queryCount === 1 && state.queryEnabled &&
        state.targets.every(target => target.count === 1 && (target.enabled || target.selected));
    }
    function setValue(element, value) {
      if (!DOM.enabled(element) || element.readOnly) throw new HelperError('INPUT_DISABLED', '目标输入框当前不可编辑。');
      const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function filterSignature(optional = false) {
      const currentForm = form(optional);
      if (!currentForm) return null; // SPA重挂载期间不把缺失表单误判成用户改动。
      return JSON.stringify({
        fields: all('input, textarea, select', currentForm).map(element => ({
          name: element.name || element.id || element.getAttribute('data-testid') || '',
          type: element.type,
          value: element.value,
          checked: /checkbox|radio/.test(element.type) ? element.checked : undefined,
        })),
        selected: all(Config.filterSelector, DOM.root()).filter(DOM.selected).map(text).sort(),
      });
    }
    const recordKey = ({ order, goodsId, time }) => JSON.stringify([order, goodsId, time]);
    function identity(group, shopName = '') {
      const row = one(Config.selectors.row, '评价正文行', group);
      const wrapper = one(Config.selectors.content, '评价正文容器', row);
      const orderValues = [...new Set([...group.innerText.matchAll(/订单编号[：:]\s*([\d-]+)/g)].map(match => match[1]))];
      const goodsText = text(one('.goods-id', '评价商品ID', group));
      const goodsId = /^(?:ID|商品ID)\s*[：:]\s*(\d+)$/i.exec(goodsText)?.[1];
      const reading = ReviewTime.read(wrapper, { order: orderValues.length === 1 ? orderValues[0] : null,
        goodsId: goodsId || null });
      const time = reading.value;
      if (orderValues.length !== 1 || !goodsId) {
        throw new HelperError('INCOMPLETE_RECORD', '评价身份或全文不可读取。');
      }
      return { shop: shopName, order: orderValues[0], goodsId, time, timeDiagnostics: reading.diagnostics,
        key: recordKey({ order: orderValues[0], goodsId, time }) };
    }
    function record(group, shopName) {
      const value = identity(group, shopName);
      const wrapper = one(Config.selectors.content, '评价正文容器', one(Config.selectors.row, '评价正文行', group));
      const content = wrapper.firstElementChild?.innerText;
      if (typeof content !== 'string' || !content.length) throw new HelperError('INCOMPLETE_RECORD', '评价全文不可读取。');
      return { ...value, content };
    }
    function eligible(content) {
      const match = Config.replyPattern.exec(content);
      return Boolean(match && match[0] === content); // JS的$也能匹配末尾换行之前；显式检查全文长度。
    }
    const table = (optional = false) => one(Config.selectors.table, '评价结果表', DOM.root() || document, optional);
    const groups = () => all(Config.selectors.group, table()).filter(DOM.visible);
    function readRow(read, group, shopName, onError) {
      try { return read(group, shopName); }
      catch (error) {
        if (!['INCOMPLETE_RECORD', 'RECORD_TIME_MISSING', 'RECORD_TIME_AMBIGUOUS', 'DOM_NOT_UNIQUE'].includes(error.code)) throw error;
        onError?.(error, group);
        return null;
      }
    }
    const pageRecords = (shopName, onError) => groups().map(group => readRow(record, group, shopName, onError)).filter(Boolean);
    function find(recordValue) {
      const matches = groups().filter(group => readRow(identity, group, recordValue.shop)?.key === recordValue.key);
      if (matches.length > 1) throw new HelperError('DUPLICATE_RECORD', '当前页评价身份重复，已停止。');
      return matches[0] || null;
    }
    const page = ReviewPagination.read;
    const canTurn = (element) => Boolean(element && DOM.enabled(element) && !/PGT_disabled/.test(element.className));
    const hardLoading = ['[aria-busy="true"]', '[data-testid="beast-core-loading"]'];
    const softLoading = '[class*="LOA_loading"]';
    let residual = { signature: '', since: null };
    function resetResidual() { residual = { signature: '', since: null }; }
    // 分层识别：硬加载（缺少容器/表格、aria-busy、官方loading组件、空表占位）永不放行；
    // 软残留（已有记录、仅残留LOA_loading）必须连续稳定后才放行，并记入诊断证据。
    function busyDetails() {
      let root = null, rootError = '', currentTable = null, currentForm = null;
      try { root = DOM.root(); } catch (error) { rootError = error.code || error.name; }
      try { currentForm = root ? form(true) : null; } catch { currentForm = null; }
      try { currentTable = root ? table(true) : null; } catch { currentTable = null; }
      let rows = 0;
      try { rows = currentTable ? groups().length : 0; } catch { rows = 0; }
      const matchedSelectors = [];
      const samples = [];
      let visibleCount = 0;
      function count(selector) {
        let values = [];
        try { values = root ? all(selector, root).filter(DOM.visible) : []; } catch { values = []; }
        if (values.length) matchedSelectors.push(selector);
        visibleCount += values.length;
        for (const element of values) {
          if (samples.length >= 4) break;
          samples.push({ selector, className: String(element.className).slice(0, 160),
            text: text(element).slice(0, 80) });
        }
        return values.length;
      }
      let tableText = '';
      try { tableText = currentTable ? text(currentTable) : ''; } catch { tableText = ''; }
      const placeholder = !rows && /^(?:加载中|正在加载)[\s.…。!！]*$/.test(tableText);
      let rootBusy = false;
      try { rootBusy = Boolean(root?.matches?.(hardLoading[0])); } catch { rootBusy = false; }
      const ariaBusy = rootBusy || count(hardLoading[0]) > 0;
      const componentLoading = count(hardLoading[1]) > 0;
      const hard = !root || !currentForm || !currentTable || placeholder || ariaBusy || componentLoading;
      const soft = !hard && count(softLoading) > 0;
      let signature = '';
      if (soft) {
        try {
          signature = JSON.stringify({ table: currentTable ? tableFingerprint() : '', rows,
            nodes: all(softLoading, root).filter(DOM.visible)
              .map(element => `${element.className}|${text(element).slice(0, 40)}`) });
        } catch { signature = `rows:${rows}`; }
      }
      return { active: hard || soft, hard, soft, rootMissing: !root, formMissing: !currentForm,
        tableMissing: !currentTable, placeholder, ariaBusy, componentLoading, rootError,
        matchedSelectors, visibleCount, recordCount: rows, samples, signature };
    }
    // allowResidual=false 时任何加载都阻塞（用于“点击是否被受理”的判断）。
    function loadingState(allowResidual = true) {
      const details = busyDetails();
      if (details.hard) { resetResidual(); return { blocked: true, details, residualStableMs: 0, evidence: 'hard_loading' }; }
      if (!details.soft) { resetResidual(); return { blocked: false, details, residualStableMs: 0, evidence: '' }; }
      if (!allowResidual || !details.recordCount) {
        return { blocked: true, details, residualStableMs: 0, evidence: 'soft_loading' };
      }
      if (details.signature !== residual.signature) residual = { signature: details.signature, since: performance.now() };
      const stableMs = performance.now() - (residual.since ?? performance.now());
      const released = stableMs >= Config.residualLoadingStableMs;
      return { blocked: !released, details, residualStableMs: Math.round(stableMs),
        evidence: released ? 'residual_loading_stable' : 'soft_loading' };
    }
    const busy = () => loadingState().blocked;
    function tableFingerprint() {
      return JSON.stringify({ text: table().innerText, groups: groups().map(group => group.innerText) });
    }
    function listDiagnostics() {
      const values = table(true) ? groups() : [];
      return { visibleRecordCount: values.length, truncated: values.length > 20,
        identities: values.slice(0, 20).map(group => {
          try {
            const { order, goodsId, time } = identity(group);
            return { order, goodsId, time };
          } catch (error) {
            return { error: { code: error.code || error.name, message: error.message, details: error.details } };
          }
        }) };
    }
    function fingerprint() {
      const p = page();
      return JSON.stringify({ text: table().innerText, page: p.number, total: p.total,
        next: canTurn(p.next), prev: canTurn(p.prev) });
    }
    function empty() {
      return /暂无(?:数据|评价|相关记录)|没有(?:评价|数据|相关记录)|无查询结果/.test(text(table())) || page().total === 0;
    }
    function replyLink(group) {
      const matches = all('a, button', group).filter(element =>
        DOM.visible(element) && /^回复[\/／]互动$/.test(text(element)));
      if (matches.length !== 1 || !DOM.enabled(matches[0])) throw new HelperError('REPLY_LINK_UNAVAILABLE', '对应评价的回复/互动入口不可唯一点击。');
      return matches[0];
    }
    const modals = () => all(Config.selectors.modal).filter(DOM.visible);
    function modal() {
      const visible = modals();
      if (visible.length !== 1 || text(visible[0].querySelector(Config.selectors.modalTitle)) !== '快捷回复') {
        throw new HelperError('UNEXPECTED_MODAL', '未出现唯一“快捷回复”弹框，可能进入了互动详情，已停止。');
      }
      return visible[0];
    }
    // 只认独立的精确成功文本，不把包含历史提示的整页/表格当作证据。
    function successMessages() {
      return all('div, span, p, [role="status"], [role="alert"]').filter(element =>
        DOM.visible(element) && /^回复成功[！!。]?$/.test(text(element)) &&
        !element.closest(Config.selectors.table) && !element.querySelector('input, textarea'));
    }
    function replyEcho(rec) {
      if (!table(true)) return false;
      const group = find(rec);
      return group && all('*', group).some(element => DOM.visible(element) &&
        element.innerText === rec.replyText && !element.closest(Config.selectors.content));
    }
    return Object.freeze({ all, text, one, shopLabel, form, goods, queryButton, startupState, startupReady, setValue,
      filterSignature, recordKey, record, pageRecords, eligible, table, groups, find, page, canTurn, busy, busyDetails,
      loadingState, resetResidual,
      tableFingerprint, listDiagnostics, fingerprint, empty,
      replyLink, modals, modal, successMessages, replyEcho });
  })();

  const IndexedJournal = (() => {
    const migrated = 'indexedDB';
    function open(name, storeOptions, unavailable, version = 1, expiryIndex = false) {
      let connection;
      function database() {
        if (!connection) {
          connection = new Promise((resolve, reject) => {
            const request = indexedDB.open(name, version);
            let blocked = false;
            request.onupgradeneeded = event => {
              if (event.oldVersion === 0) {
                const attempts = request.result.createObjectStore('attempts', storeOptions);
                if (expiryIndex) attempts.createIndex('expiry', 'expiresAt');
                request.result.createObjectStore('metadata');
              }
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => {
              blocked = true;
              reject(new Error('Journal database upgrade is blocked'));
            };
            request.onsuccess = () => {
              const db = request.result;
              if (blocked) { db.close(); return; }
              db.onclose = () => { connection = undefined; };
              db.onversionchange = () => { db.close(); connection = undefined; };
              resolve(db);
            };
          }).catch(error => { connection = undefined; throw unavailable(error); });
        }
        return connection;
      }
      async function transact(stores, mode, operation) {
        const db = await database();
        return new Promise((resolve, reject) => {
          const transaction = mode === 'readwrite' ? db.transaction(stores, mode, { durability: 'strict' })
            : db.transaction(stores, mode);
          let requests;
          transaction.oncomplete = () => resolve(requests.map(request => request.result));
          transaction.onabort = () => reject(transaction.error || new Error('Journal transaction aborted'));
          try { requests = operation(transaction); }
          catch (error) {
            reject(error);
            try { transaction.abort(); } catch { /* 事务可能已经中止。 */ }
          }
        }).catch(error => { throw unavailable(error); });
      }
      const state = async () => (await transact(['metadata'], 'readonly', transaction => {
        const meta = transaction.objectStore('metadata');
        return [meta.get('legacyMigration'), meta.get('revision')];
      }));
      const view = () => transact(['metadata', 'attempts'], 'readonly', transaction =>
        [transaction.objectStore('metadata').get('revision'), transaction.objectStore('attempts').getAll()]);
      async function change(operation) {
        const revision = crypto.randomUUID();
        const results = await transact(['attempts', 'metadata'], 'readwrite', transaction => [
          ...operation(transaction.objectStore('attempts'), transaction.objectStore('metadata')),
          transaction.objectStore('metadata').put(revision, 'revision'),
        ]);
        return { revision, results };
      }
      async function prepare(key, readLegacy, toRows, invalid, conflict) {
        const [current, revision] = await state();
        if (current === 'active') return revision;
        if (current !== undefined && current !== 'prepared' && current !== 'fresh') throw invalid();
        const legacy = readLegacy();
        if (legacy === migrated && current === undefined) throw invalid();
        const rows = legacy && legacy !== migrated ? toRows(legacy) : [];
        if (current === 'fresh' && rows.length) throw conflict();
        let latest = revision;
        if (rows.length) {
          const imported = await change((store, meta) => [store.clear(),
            ...rows.map(row => store.add(row)), meta.put('prepared', 'legacyMigration')]);
          latest = imported.revision;
          // 旧台账确实存在时，先持久迁移并封住旧版本写入口。
          Ledger.write(localStorage, key, { schema: 2, storage: migrated });
        } else if (legacy !== migrated) {
          // 先登记新库状态；中断在标记写入与激活之间时，下一次可以继续。
          if (current === undefined) await setState('fresh');
          try { Ledger.write(localStorage, key, { schema: 2, storage: migrated }); }
          catch (error) {
            if (current === 'prepared') throw error;
            // 首次启用无旧记录时可直接使用新库；每次启动仍检查是否出现旧版记录。
            return latest;
          }
        }
        await setState('active');
        return latest;
      }
      const setState = value => transact(['metadata'], 'readwrite', transaction =>
        [transaction.objectStore('metadata').put(value, 'legacyMigration')]);
      return Object.freeze({ state, view, change, prepare, transact });
    }
    return Object.freeze({ open, migrated });
  })();

  const BatchSnapshot = (() => {
    const statuses = new WeakMap();
    const count = (batch, status) => batch.statusCounts ? batch.statusCounts[status] || 0
      : batch.records.filter(rec => rec.status === status).length;
    function update(batch, record = batch.records.at(-1)) {
      const counts = batch.statusCounts ||= {};
      if (record && statuses.get(record) !== record.status) {
        const previous = statuses.get(record);
        if (previous) counts[previous] -= 1;
        counts[record.status] = (counts[record.status] || 0) + 1;
        statuses.set(record, record.status);
      }
      const { confirmed = 0, submitting = 0, submitted_unverified = 0, skipped_pending_history = 0 } = counts;
      const skipped = Object.keys(counts).reduce((total, status) => total +
        (status.startsWith('skipped_') ? counts[status] : 0), 0);
      batch.summary = batch.taskMode === 'report'
        ? { checked: batch.records.length, reported: confirmed, skipped, pending: submitting + submitted_unverified,
          skippedPending: skipped_pending_history }
        : { checked: batch.records.length, replied: confirmed, skipped };
    }
    function persist(key, batch) {
      try { Ledger.write(sessionStorage, key, batch); }
      catch {
        const { records, rowIssues, queries, recoveries, events, progress, interruptedStep,
          reconciliationObservations, error, ...summary } = batch;
        const result = { ...summary, records: [], snapshotDetail: 'summary',
          progress: progress && { code: progress.code, label: progress.label },
          error: error && { code: error.code, message: error.message } };
        try { Ledger.write(sessionStorage, key, result); }
        catch { try { sessionStorage.removeItem(key); } catch { /* 本页内存保留批次。 */ } }
      }
    }
    return Object.freeze({ count, update, persist });
  })();

  const Ledger = (() => {
    function read(store, key, fallback, invalidCode = 'STORAGE_UNAVAILABLE') {
      let value;
      try {
        value = store.getItem(key);
      } catch {
        throw new HelperError('STORAGE_UNAVAILABLE', '本机台账无法读取；操作停止。');
      }
      try { return value ? JSON.parse(value) : fallback; } catch {
        throw new HelperError(invalidCode, invalidCode === 'INVALID_TEMPLATE'
          ? '本机文案配置格式异常，请重新保存文案或恢复默认。' : '本机台账格式异常；操作停止。');
      }
    }
    function write(store, key, value) {
      try {
        const text = JSON.stringify(value);
        store.setItem(key, text);
        if (store.getItem(key) !== text) throw new Error('Persistence mismatch');
      } catch (cause) {
        throw new HelperError('STORAGE_UNAVAILABLE', '本机台账无法保存；操作停止。', { cause });
      }
    }
    function remove(store, key) {
      try {
        const existed = store.getItem(key) !== null;
        if (!existed) return false;
        store.removeItem(key);
        if (store.getItem(key) !== null) throw new Error('Removal mismatch');
        return existed;
      } catch {
        throw new HelperError('STORAGE_UNAVAILABLE', '待执行任务无法清除；请关闭当前标签页并检查浏览器存储，再重新启动。');
      }
    }
    const statuses = ['submitting', 'submitted_unverified', 'confirmed', 'not_replied_user_verified'];
    const invalid = () => new HelperError('INVALID_JOURNAL', '回复台账格式异常，无法安全确认防重记录。');
    const pending = entry => ['submitting', 'submitted_unverified'].includes(entry.status);
    const store = IndexedJournal.open(Config.replyDatabase, { keyPath: 'key' }, cause =>
      new HelperError('STORAGE_UNAVAILABLE', '回复防重台账无法访问，操作停止。', { cause }));
    const migrationConflict = () => new HelperError('LEGACY_REPLY_CONFLICT',
      '已启用新回复台账后发现旧版回复记录，请核对旧版与当前版的记录。');
    let entries;
    let byIdentity;
    let revision;
    let batchSnapshot;
    function readLegacy() {
      const data = read(localStorage, Config.journalKey, null, 'INVALID_JOURNAL');
      if (data === null) return null;
      if (data.schema === 2 && data.storage === IndexedJournal.migrated) return IndexedJournal.migrated;
      if (data.schema !== 1 || !data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)) throw invalid();
      return data;
    }
    function legacyRows(data) {
      return Object.entries(data.entries).map(([key, entry]) => {
        let parts;
        try { parts = JSON.parse(key); } catch { throw invalid(); }
        if (!Array.isArray(parts) || ![3, 4].includes(parts.length) ||
            !parts.slice(-3).every(value => typeof value === 'string' && value.length)) throw invalid();
        const fields = [entry?.order, entry?.goodsId, entry?.time];
        const identity = JSON.stringify(parts.slice(-3));
        if (fields.some((value, i) => typeof value === 'string' && value && value !== parts.at(i - 3))) throw invalid();
        return { key, identity, entry, quarantined: entry?.key !== key || !statuses.includes(entry?.status) ||
          !fields.every(Boolean) || entry.shop !== undefined && typeof entry.shop !== 'string' ||
          entry.history !== undefined && !Array.isArray(entry.history) };
      });
    }
    function cache(row) {
      entries.set(row.key, row);
      if (!byIdentity.has(row.identity)) byIdentity.set(row.identity, new Map());
      byIdentity.get(row.identity).set(row.key, row);
    }
    function load(rows, token) {
      entries = new Map();
      byIdentity = new Map();
      rows.forEach(cache);
      revision = token;
    }
    async function prepare() {
      const token = await store.prepare(Config.journalKey, readLegacy, legacyRows, invalid, migrationConflict);
      if (!entries || token !== revision) {
        const [next, rows] = await store.view();
        load(rows, next);
      }
    }
    async function refreshJournal() {
      const before = revision;
      const [state, token] = await store.state();
      if (!state) {
        const legacy = readLegacy();
        if (legacy === IndexedJournal.migrated) throw invalid();
        return legacy || { schema: 1, entries: {} };
      }
      if (state === 'prepared' && readLegacy() !== IndexedJournal.migrated) return journal();
      if (entries && token === revision) return journal();
      const [next, rows] = await store.view();
      if (!Actions.status().busy && before === revision) load(rows, next);
      return snapshot(rows);
    }
    const snapshot = rows => ({ schema: 1, entries: Object.fromEntries(Array.from(rows,
      row => [row.key, structuredClone(row.entry)])) });
    function journal() {
      if (entries) return snapshot(entries.values());
      const legacy = readLegacy();
      if (legacy === IndexedJournal.migrated) throw new HelperError('REPLY_JOURNAL_LOADING', '正在读取回复台账，请稍候。');
      return legacy || { schema: 1, entries: {} };
    }
    function previous(rec) {
      const rows = [...(byIdentity.get(rec.key)?.values() || [])];
      const unsafe = rows.find(row => row.quarantined);
      if (unsafe) return { key: unsafe.key, status: 'quarantined' };
      const values = rows.map(row => row.entry);
      return values.find(pending) || values.find(entry => entry.status === 'confirmed') ||
        values.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
    }
    async function put(row) {
      const result = await store.change(attempts => [attempts.put(row)]);
      cache(row);
      revision = result.revision;
    }
    async function submission(rec, status, evidence = '') {
      const original = entries.get(rec.key);
      const prior = status === 'submitting' ? previous(rec) : original?.entry;
      const history = prior ? [...(prior.history || []),
        { status: prior.status, at: prior.at, evidence: prior.evidence,
          manualVerification: prior.manualVerification, key: prior.key }] : [];
      const entry = { key: rec.key, shop: rec.shop, order: rec.order, goodsId: rec.goodsId,
        time: rec.time, status, replyText: rec.replyText, entryDiagnostics: structuredClone(rec.entryDiagnostics),
        at: new Date().toISOString(), evidence, history };
      if (entry.entryDiagnostics) delete entry.entryDiagnostics.last;
      await put({ key: rec.key, identity: rec.key, entry });
      rec.status = status;
      rec.evidence = evidence;
      return original;
    }
    async function release(rec, original) {
      if (original) await put(original);
      else {
        const result = await store.change(attempts => [attempts.delete(rec.key)]);
        entries.delete(rec.key);
        byIdentity.get(rec.key).delete(rec.key);
        revision = result.revision;
      }
    }
    function saveBatch(batch) {
      BatchSnapshot.update(batch);
      batchSnapshot = batch;
    }
    const lastBatch = () => batchSnapshot || read(sessionStorage, Config.batchKey, null);
    async function resolve(key, verdict, note) {
      if (Actions.status().busy) throw new HelperError('BUSY', '批次执行期间不能修改台账。');
      if (!['confirmed', 'not_replied_user_verified'].includes(verdict) || !String(note || '').trim()) {
        throw new HelperError('INVALID_RESOLUTION', '人工核验必须明确结论并填写依据。');
      }
      if (!navigator.locks?.request) throw new HelperError('LOCK_UNAVAILABLE', '浏览器不支持运行锁。');
      return navigator.locks.request(Config.lockName, { ifAvailable: true }, async lock => {
        if (!lock) throw new HelperError('OTHER_TAB_BUSY', '其他标签页正在运行，无法人工核验。');
        await prepare();
        const row = entries.get(key);
        if (!row || row.quarantined || !pending(row.entry)) {
          throw new HelperError('NO_UNCERTAIN_ENTRY', '没有该提交对应的未知回复。');
        }
        const entry = structuredClone(row.entry);
        entry.history = [...(entry.history || []),
          { status: entry.status, at: entry.at, evidence: entry.evidence }];
        entry.status = verdict;
        entry.manualVerification = { note: String(note), at: new Date().toISOString() };
        entry.at = entry.manualVerification.at;
        await put({ ...row, entry });
        return structuredClone(entry);
      });
    }
    async function exportData() {
      const data = await refreshJournal();
      const blob = new Blob([JSON.stringify({ mode: 'reply', exportedAt: new Date().toISOString(),
        build: { version: Config.version, channel: Config.channel, branch: Config.branch, baseVersion: Config.baseVersion },
        runtime: Actions.status(), startupDOM: ReviewDOM.startupState(Config.targets),
        batch: lastBatch(), journal: data }, null, 2)],
        { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `pdd-evaluation-${Date.now()}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return Object.freeze({ read, write, remove, journal, refreshJournal, prepare, previous, submission, release, saveBatch, lastBatch, resolve, exportData });
  })();

  const Templates = (() => {
    const defaults = () => ({ replyText: Config.replyText, reportText: Config.reportText });
    function validate(kind, text) {
      const min = kind === 'reply' ? 1 : 20;
      const max = kind === 'reply' ? 200 : 500;
      if (!['reply', 'report'].includes(kind) || typeof text !== 'string' ||
          !text.trim() || text.length < min || text.length > max) {
        throw new HelperError('INVALID_TEMPLATE',
          `${kind === 'reply' ? '回复' : '举报'}文案须为${min}～${max}字，不能只有空白。`);
      }
      return text; // 原样保存空白和换行；提交时不擅自改写。
    }
    function stored() {
      const value = Ledger.read(localStorage, Config.templatesKey, null, 'INVALID_TEMPLATE');
      if (value === null) return defaults();
      if (value?.schema !== 1) throw new HelperError('INVALID_TEMPLATE', '本机文案配置格式异常，请重新保存文案。');
      return value;
    }
    function snapshot() {
      const value = stored();
      return { replyText: validate('reply', value.replyText), reportText: validate('report', value.reportText) };
    }
    function forRun(kind, value = stored()) {
      const key = `${kind}Text`;
      return { [key]: validate(kind, value[key]) };
    }
    function save(kind, text) {
      if (Actions.status().busy) throw new HelperError('BUSY', '任务运行中不能保存文案。');
      validate(kind, text);
      let previous;
      try { previous = stored(); } catch (error) {
        if (error.code !== 'INVALID_TEMPLATE') throw error;
        previous = defaults();
      }
      const value = { ...previous, [`${kind}Text`]: text };
      Ledger.write(localStorage, Config.templatesKey, { schema: 1, ...value });
      return value;
    }
    return Object.freeze({ defaults, validate, snapshot, forRun, save,
      reset: kind => save(kind, defaults()[`${kind}Text`]) });
  })();

  const QueryResponse = (() => {
    // 只旁观网页自行发起的请求，不发请求、不改变请求参数或网页收到的响应。
    // 包装器在document-start安装，避免页面先缓存原生fetch/XHR后旁观失效。
    // 接口路径不是完成凭据；只有本次点击后的列表结构、第1页身份与当前DOM一致才作证。
    // 全店查询可能一次返回整批，因此只允许核验“第1页连续前缀”，绝不截取任意首N条。
    // 全店查询可能一次返回数千条；身份比较只需要订单与商品字段，正常不会形成高内存占用。
    const maxListLength = 10000;
    const limit = 8 * 1024 * 1024;
    const maxRequests = 32;
    const reportResponseLimit = 16 * 1024;
    let sequence = 0;
    let active = null;
    let reportActive = null;
    const prototype = window.XMLHttpRequest?.prototype;
    const metadata = new WeakMap();
    const fetchWrappers = new WeakSet();
    const openWrappers = new WeakSet();
    const sendWrappers = new WeakSet();
    let fetchDepth = 0;
    const sending = new WeakSet();
    const first = (value, keys) => keys.map(key => value?.[key]).find(item =>
      typeof item === 'string' || typeof item === 'number');
    const listKey = key => /list|item|record|review|evaluat|comment|feedback|rate|row|data/i.test(key || '');
    const queryHint = path => /evaluat|review|comment|feedback|rate/i.test(path || '');
    const writePath = path => /(?:^|\/)(?:report|reply|submit|create|edit|update|delete|remove|export)(?:\/|$)/i.test(path || '');

    function candidate(raw, method) {
      try {
        const url = new URL(raw, location.href);
        const verb = String(method || 'GET').toUpperCase();
        return url.origin === location.origin && ['GET', 'POST'].includes(verb) && !writePath(url.pathname) &&
          !/\.(?:js|css|png|jpe?g|gif|webp|svg|woff2?|ttf|ico)$/i.test(url.pathname)
          ? url.pathname : '';
      } catch { return ''; }
    }
    function begin(raw, method, transport) {
      if (!active || active.closed || active.requests.length >= maxRequests) return null;
      const endpoint = candidate(raw, method);
      if (!endpoint) return null;
      const entry = { id: ++sequence, endpoint, transport, method: String(method || 'GET').toUpperCase(),
        state: 'pending', startedAt: new Date().toISOString(),
        requestOffsetMs: Math.max(0, Math.round(performance.now() - active.armedAt)) };
      Object.defineProperty(entry, 'owner', { value: active });
      active.requests.push(entry);
      return entry;
    }
    function beginReport(raw, method) {
      const owner = reportActive;
      if (!owner || String(method || 'GET').toUpperCase() !== 'POST') return null;
      try {
        if (new URL(raw, location.href).origin !== location.origin) return null;
      } catch { return null; }
      // 仅关联提交按钮同步触发且唯一的同源 POST。多个请求时由页面证据判定。
      return ++owner.requests === 1 ? owner : null;
    }
    function completeReport(owner, body, status, source) {
      // 同步 XHR 也等本次点击的处理器全部返回，再确认是否只有一个候选。
      queueMicrotask(() => {
        if (!owner.closed && owner.requests === 1) owner.onResponse(body, status, source);
      });
    }
    async function completeReportFetch(owner, response) {
      if (owner.closed || owner.requests !== 1) return;
      if (!/json/i.test(response.headers.get('content-type') || '') ||
          Number(response.headers.get('content-length')) > reportResponseLimit) return;
      const reader = response.clone().body?.getReader();
      if (!reader) return;
      try {
        const decoder = new TextDecoder();
        let text = '', bytes = 0;
        while (!owner.closed) {
          const part = await reader.read();
          if (part.done) {
            completeReport(owner, JSON.parse(text + decoder.decode()), response.status, 'fetch');
            break;
          }
          bytes += part.value.byteLength;
          if (bytes > reportResponseLimit) break;
          text += decoder.decode(part.value, { stream: true });
        }
      } finally { void reader.cancel().catch(() => {}); }
    }
    // 通用递归只负责发现“含订单号与商品ID的对象列表”，不依赖具体接口字段路径。
    function parse(value) {
      const candidates = [];
      const rejection = (path, reason, detail = {}) => {
        if (candidates.length < 10) candidates.push({ path, reason, ...detail });
      };
      if (typeof value === 'string' && /^[\[{]/.test(value.trim())) {
        try { value = JSON.parse(value); } catch { /* 非JSON字符串不是列表响应。 */ }
      }
      if (!value || typeof value !== 'object' ||
          value.success !== undefined && ![true, 1].includes(value.success) || value.success !== true &&
          [value.error_code, value.errorCode, value.code].some(code =>
            code !== undefined && ![0, '0', 200, '200'].includes(code))) {
        rejection('$', 'invalid_envelope');
        return { lists: null, candidates };
      }
      const lists = [];
      const paths = [];
      const queue = [{ node: value, path: '$', key: '', depth: 0 }];
      const visited = new WeakSet();
      let visitedCount = 0;
      while (queue.length && visitedCount++ < 2500) {
        const current = queue.shift();
        const node = current.node;
        if (!node || typeof node !== 'object' || visited.has(node) || current.depth > 7) continue;
        visited.add(node);
        if (Array.isArray(node)) {
          if (!node.length) {
            if (listKey(current.key)) {
              lists.push([]);
              paths.push(current.path);
              rejection(current.path, 'empty_list', { length: 0 });
            }
            continue;
          }
          const rows = node.map(item => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
            const order = first(item, ['order_sn', 'orderSn', 'order_no', 'orderNo', 'order_number', 'orderNumber']);
            const goodsId = first(item, ['goods_id', 'goodsId', 'product_id', 'productId']);
            return order !== undefined && goodsId !== undefined
              ? { order: String(order), goodsId: String(goodsId) } : null;
          });
          if (rows.every(Boolean)) {
            if (node.length > maxListLength) {
              rejection(current.path, 'list_too_long', { length: node.length });
              continue;
            }
            lists.push(rows);
            paths.push(current.path);
            rejection(current.path, 'accepted', { length: rows.length,
              sample: rows.slice(0, 2) });
            continue;
          }
          for (let index = 0; index < Math.min(node.length, 200); index++) {
            if (node[index] && typeof node[index] === 'object') {
              queue.push({ node: node[index], path: `${current.path}[${index}]`, key: current.key,
                depth: current.depth + 1 });
            }
          }
          if (!rows.some(Boolean)) rejection(current.path, 'identity_missing',
            { length: node.length, invalidCount: rows.filter(row => !row).length });
          continue;
        }
        const page = first(node, ['page_no', 'pageNo', 'page_num', 'pageNum', 'current_page', 'currentPage']);
        if (page !== undefined && Number(page) !== 1) {
          rejection(current.path, 'not_first_page', { page: Number(page) });
          continue;
        }
        for (const key of Object.keys(node)) {
          const child = node[key];
          if (child && typeof child === 'object') {
            queue.push({ node: child, path: `${current.path}.${key}`, key,
              depth: current.depth + 1 });
          }
        }
      }
      const unique = [...new Map(lists.map((list, index) => [JSON.stringify(list),
        { list, path: paths[index] }])).values()];
      if (unique.length) return { lists: unique.map(entry => entry.list),
        path: unique.map(entry => entry.path).join(' | '), candidates };
      if (!candidates.length) rejection('$', 'no_list_found');
      return { lists: null, candidates };
    }
    function complete(entry, status, value) {
      if (!entry || entry.owner.closed || entry.owner !== active) return;
      entry.httpStatus = status;
      entry.completedAt = new Date().toISOString();
      if (status < 200 || status >= 300) { entry.state = 'http_error'; return; }
      const keys = node => node && typeof node === 'object' && !Array.isArray(node)
        ? Object.keys(node).filter(key => /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(key)).slice(0, 20) : [];
      entry.responseShape = { root: Array.isArray(value) ? 'array' : typeof value,
        rootKeys: keys(value), resultKeys: keys(value?.result), dataKeys: keys(value?.data) };
      try {
        const parsed = parse(value);
        entry.state = parsed.lists ? 'list_response' : 'unrecognized_response';
        entry.lists = parsed.lists || null;
        entry.listPath = parsed.path || '';
        entry.listCandidates = parsed.candidates;
      } catch {
        entry.state = 'unrecognized_response';
        entry.listCandidates = [{ path: '$', reason: 'parse_error' }];
      }
    }
    // 每层只转发给创建时捕获的函数；页面再包一层后重装，旧层也不会反向调用新层。
    function wrapFetch(target) {
      return function (...args) {
        // 页面外层可能继续调用旧观察器；同一同步转发链只在最外层登记一次。
        if (fetchDepth) return Reflect.apply(target, this, args);
        let entry;
        let reportEntry;
        try {
          entry = begin(args[0]?.url || args[0], args[1]?.method || args[0]?.method, 'fetch');
          reportEntry = beginReport(args[0]?.url || args[0], args[1]?.method || args[0]?.method);
        } catch { /* 旁观失败不影响网页请求。 */ }
        let promise;
        fetchDepth++;
        try { promise = Reflect.apply(target, this, args); }
        catch (error) {
          if (entry && !entry.owner.closed) {
            entry.state = 'network_error';
            entry.completedAt = new Date().toISOString();
          }
          throw error;
        } finally { fetchDepth--; }
        if (entry) void promise.then(async response => {
          if (entry.owner.closed || entry.owner !== active) return;
          entry.httpStatus = response.status;
          if (!response.ok) { entry.state = 'http_error'; return; }
          let reader;
          try {
            if (Number(response.headers.get('content-length')) > limit) throw new Error('response_too_large');
            reader = response.clone().body?.getReader();
            if (!reader) throw new Error('unreadable_response');
            const decoder = new TextDecoder();
            let text = '', size = 0;
            while (!entry.owner.closed) {
              const part = await reader.read();
              if (part.done) break;
              size += part.value.byteLength;
              if (size > limit) throw new Error('response_too_large');
              text += decoder.decode(part.value, { stream: true });
            }
            if (!entry.owner.closed) complete(entry, response.status, JSON.parse(text + decoder.decode()));
          } catch (error) {
            if (!entry.owner.closed) {
              entry.state = 'unrecognized_response';
              entry.listCandidates = [{ path: '$', reason: String(error?.message || 'read_error').slice(0, 80) }];
            }
          } finally { if (reader) void reader.cancel().catch(() => {}); }
        }, () => { if (!entry.owner.closed) entry.state = 'network_error'; }).catch(() => {
          if (!entry.owner.closed) entry.state = 'unrecognized_response';
        });
        if (reportEntry) void promise.then(response => completeReportFetch(reportEntry, response))
          .catch(() => { /* 读取旁观响应失败仍由页面证据判定。 */ });
        return promise;
      };
    }
    function wrapOpen(target) {
      return function (method, url, ...rest) {
        metadata.set(this, { method, url });
        return Reflect.apply(target, this, [method, url, ...rest]);
      };
    }
    function wrapSend(target) {
      return function (...args) {
        if (sending.has(this)) return Reflect.apply(target, this, args);
        const request = metadata.get(this);
        const entry = request && begin(request.url, request.method, 'xhr');
        const reportEntry = request && beginReport(request.url, request.method);
        let cleanup;
        if (entry || reportEntry) {
          const done = () => {
            cleanup();
            if (entry) {
              try {
                if (!entry.owner.closed && entry.owner === active) {
                  const value = this.responseType === 'json' ? this.response
                    : (!this.responseType || this.responseType === 'text') && this.responseText.length <= limit
                      ? JSON.parse(this.responseText) : null;
                  complete(entry, this.status, value);
                }
              } catch {
                if (!entry.owner.closed) entry.state = this.status ? 'unrecognized_response' : 'network_error';
              }
            }
            if (reportEntry && !reportEntry.closed && reportEntry.requests === 1) {
              try {
                const body = this.responseType === 'json' ? this.response
                  : (!this.responseType || this.responseType === 'text') && this.responseText.length <= reportResponseLimit
                    ? JSON.parse(this.responseText) : null;
                completeReport(reportEntry, body, this.status, 'xhr');
              } catch { /* 读取旁观响应失败仍由页面证据判定。 */ }
            }
          };
          cleanup = () => this.removeEventListener('loadend', done);
          this.addEventListener('loadend', done, { once: true });
          entry?.owner.cleanups.push(cleanup);
          reportEntry?.cleanups.push(cleanup);
        }
        sending.add(this);
        try { return Reflect.apply(target, this, args); }
        catch (error) {
          cleanup?.();
          if (entry && !entry.owner.closed) {
            entry.state = 'network_error';
            entry.completedAt = new Date().toISOString();
          }
          throw error;
        } finally { sending.delete(this); }
      };
    }
    function installOne(object, key, factory, wrappers) {
      const target = object?.[key];
      if (typeof target !== 'function' || wrappers.has(target)) return;
      const wrapper = factory(target);
      wrappers.add(wrapper);
      object[key] = wrapper;
    }
    function install() {
      try {
        installOne(window, 'fetch', wrapFetch, fetchWrappers);
      } catch { /* 仍可用XHR与DOM证据。 */ }
      try {
        installOne(prototype, 'open', wrapOpen, openWrappers);
      } catch { /* send与DOM证据仍然有效。 */ }
      try {
        installOne(prototype, 'send', wrapSend, sendWrappers);
      } catch { /* DOM证据仍然有效。 */ }
    }
    // userscript由@run-at document-start执行，页面模块此后取得的就是旁观包装器。
    install();
    function watch() {
      if (active && !active.closed) throw new HelperError('QUERY_WATCH_BUSY', '上一条查询观察尚未结束。');
      const owner = { closed: false, armedAt: -Infinity, requests: [], resources: [], cleanups: [] };
      active = owner;
      install();
      let observer = null;
      if (typeof PerformanceObserver === 'function') {
        try {
          observer = new PerformanceObserver(list => {
            if (owner.closed || owner !== active) return;
            for (const entry of list.getEntries()) {
              if (entry.startTime < owner.armedAt || !['fetch', 'xmlhttprequest'].includes(entry.initiatorType) ||
                  owner.resources.length >= maxRequests) continue;
              try {
                const url = new URL(entry.name, location.href);
                if (url.origin !== location.origin || writePath(url.pathname) ||
                    owner.requests.some(request => request.endpoint === url.pathname)) continue;
                owner.resources.push({ id: ++sequence, endpoint: url.pathname, transport: entry.initiatorType,
                  state: 'resource_completed', durationMs: Math.round(entry.duration),
                  responseStatus: entry.responseStatus || 0,
                  requestOffsetMs: Math.max(0, Math.round(entry.startTime - owner.armedAt)) });
              } catch { /* 忽略无法解析的资源URL。 */ }
            }
          });
          observer.observe({ type: 'resource', buffered: false });
        } catch { observer = null; }
      }
      const pairsOf = rows => rows.map(({ order, goodsId }) => JSON.stringify([String(order), String(goodsId)]));
      function compare(list, pairs, { page = 1, size = null } = {}) {
        const listPairs = pairsOf(list);
        let firstMismatchIndex = null;
        const length = Math.min(listPairs.length, pairs.length);
        for (let index = 0; index < length; index++) {
          if (listPairs[index] !== pairs[index]) { firstMismatchIndex = index; break; }
        }
        if (firstMismatchIndex === null && listPairs.length === pairs.length) {
          return { matched: true, reason: 'exact_list', listLength: listPairs.length,
            domLength: pairs.length, firstMismatchIndex: null, prefix: false };
        }
        // 全店查询常一次返回整批（如198条），DOM只渲染当前页10条：允许“第1页连续前缀”。
        // 分页组件有时没有可读的size；第1页仍可由DOM非空记录与响应连续前缀直接核验。
        const prefix = page === 1 && pairs.length > 0 &&
          listPairs.length > pairs.length && firstMismatchIndex === null;
        return { matched: prefix, reason: prefix ? 'first_page_prefix'
          : firstMismatchIndex === null ? 'length_mismatch' : 'identity_mismatch',
        listLength: listPairs.length, domLength: pairs.length, firstMismatchIndex,
        prefix: Boolean(prefix) };
      }
      function matchDetails(rows, options = {}) {
        const pairs = pairsOf(rows);
        const observed = [];
        for (const entry of owner.requests) {
          for (const list of entry.lists || []) {
            const result = compare(list, pairs, options);
            observed.push({ id: entry.id, ...result });
            if (result.matched) return { ...result, requestId: entry.id };
          }
        }
        const best = observed.find(item => item.reason === 'identity_mismatch') || observed[0] || null;
        return best ? { ...best, matched: false } : { matched: false, reason: 'no_list_response',
          listLength: null, domLength: pairs.length, firstMismatchIndex: null, prefix: false };
      }
      function matches(rows, options) {
        return matchDetails(rows, options).matched;
      }
      function transport() {
        const requests = owner.requests;
        const resources = owner.resources;
        const pending = requests.some(entry => entry.state === 'pending');
        const completed = requests.filter(entry => ['list_response', 'unrecognized_response',
          'http_error', 'network_error'].includes(entry.state));
        const response = completed.find(entry => entry.state === 'list_response') ||
          completed.find(entry => queryHint(entry.endpoint)) || completed[0] || null;
        const hinted = resources.find(entry => queryHint(entry.endpoint) &&
          (!entry.responseStatus || entry.responseStatus >= 200 && entry.responseStatus < 300));
        const hintedCaptured = hinted && requests.some(entry => entry.endpoint === hinted.endpoint &&
          ['list_response', 'unrecognized_response', 'http_error', 'network_error'].includes(entry.state));
        return { observed: requests.length + resources.length > 0, pending,
          captured: requests.length, resources: resources.length,
          completed: Boolean(response || hinted),
          resourceOnly: Boolean(hinted) && !hintedCaptured,
          endpoint: (Boolean(hinted) && !hintedCaptured ? hinted.endpoint : response?.endpoint) || '' };
      }
      return {
        arm: () => {
          if (owner.closed) throw new HelperError('QUERY_WATCH_CLOSED', '查询观察已结束。');
          owner.armedAt = performance.now();
          owner.requests.length = 0;
          owner.resources.length = 0;
          install();
        },
        pending: () => owner.requests.some(entry => entry.state === 'pending'),
        transport,
        matches,
        matchDetails,
        resources: () => owner.resources.map(entry => ({ ...entry })),
        snapshot: () => owner.requests.map(({ lists, ...entry }) =>
          ({ ...entry, listSizes: lists?.map(list => list.length) })),
        close: () => {
          if (owner.closed) return;
          owner.closed = true;
          try { observer?.disconnect(); } catch { /* 已失效的观察器不影响收尾。 */ }
          for (const cleanup of owner.cleanups) cleanup();
          if (active === owner) active = null;
        },
      };
    }
    function watchReport(click, onResponse) {
      const owner = { closed: false, requests: 0, onResponse, cleanups: [] };
      const close = () => {
        owner.closed = true;
        for (const cleanup of owner.cleanups) cleanup();
      };
      install();
      reportActive = owner;
      try { click(); }
      catch (error) { close(); throw error; }
      finally { reportActive = null; }
      return close;
    }
    return Object.freeze({ watch, watchReport });
  })();
  const Results = (() => {
    function loadingProgress() {
      let details;
      try { details = ReviewDOM.busyDetails(); } catch { details = { active: false, hard: false, soft: false }; }
      let current = null, rows = 0;
      try { current = ReviewDOM.table(true); } catch { current = null; }
      try { rows = current ? ReviewDOM.groups().length : 0; } catch { rows = 0; }
      return { root: Boolean(DOM.root()), form: !details.formMissing, table: Boolean(current),
        loading: Boolean(details.active), hard: Boolean(details.hard), soft: Boolean(details.soft),
        loadingSelectors: details.matchedSelectors || [], records: details.recordCount ?? rows, rows,
        sample: current ? ReviewDOM.text(current).slice(0, 1200) : '' };
    }
    const loadingState = allowResidual => ReviewDOM.loadingState(allowResidual);
    async function currentTableStable(options) {
      let last;
      return Wait.until(() => {
        if (loadingState().blocked) { last = undefined; return false; }
        const signature = ReviewDOM.tableFingerprint();
        if (signature !== last) { last = signature; return false; }
        if (!ReviewDOM.groups().length &&
            !/暂无(?:数据|评价|相关记录)|没有(?:评价|数据|相关记录)|无查询结果/.test(ReviewDOM.text(ReviewDOM.table()))) return false;
        return { signature };
      }, { ...options, timeoutMs: Config.resultTimeoutMs, stableMs: Config.resultStableMs, extension: 'none',
        progress: loadingProgress, description: '等待当前可见评价列表稳定以核验举报' });
    }
    async function stable(options, description = '等待评价结果稳定') {
      let last;
      return Wait.until(() => {
        if (loadingState().blocked) { last = undefined; return false; }
        const signature = ReviewDOM.fingerprint();
        if (signature !== last) { last = signature; return false; }
        if (!ReviewDOM.groups().length && !ReviewDOM.empty()) return false;
        return { signature, page: ReviewDOM.page() };
      }, { ...options, timeoutMs: Config.resultTimeoutMs, stableMs: Config.resultStableMs, extension: 'none',
        retryCodes: ['PAGE_UNREADABLE', 'PAGE_AMBIGUOUS'], progress: loadingProgress, description });
    }
    // 失败原因分类，写入台账，避免所有情况都只说“超时”。
    function failureReason(detail) {
      const responses = detail.responses || [];
      const hinted = responses.filter(entry => /evaluat|review|comment|feedback|rate/i.test(entry.endpoint || ''));
      const signals = hinted.length ? hinted : responses;
      const list = signals.find(entry => entry.state === 'list_response');
      const httpError = signals.find(entry => entry.state === 'http_error');
      const networkError = signals.find(entry => entry.state === 'network_error');
      const pending = signals.find(entry => entry.state === 'pending');
      if (list) return 'QUERY_RESULT_UNVERIFIED';
      if (httpError) return 'QUERY_HTTP_ERROR';
      if (networkError) return 'QUERY_NETWORK_ERROR';
      if (pending) return 'QUERY_REQUEST_STILL_PENDING';
      if (responses.length) return 'QUERY_RESPONSE_UNRECOGNIZED';
      if (detail.transport?.resources) return 'QUERY_TRANSPORT_ONLY_UNVERIFIED';
      if (detail.busy?.hard) return 'QUERY_LOADING_STUCK';
      if (detail.busy?.soft) return 'QUERY_RESIDUAL_LOADING';
      return 'QUERY_REQUEST_NOT_OBSERVED';
    }
    function failureMessage(detail, targetPage) {
      const page = detail.page || {};
      const table = detail.table || {};
      const responses = detail.responses || [];
      const list = responses.find(entry => entry.state === 'list_response');
      const transport = detail.transport || {};
      const parts = [`等待查询/翻页完成${targetPage ? `（第${targetPage}页）` : ''}失败：`
        + `当前第${page.number ?? '未知'}页，表格${table.rows ?? 0}条，已点击${detail.clicks ?? 0}次。`];
      if (detail.clicks === 1 && targetPage === 1) parts.push('本次只发送一次查询，未重复点击覆盖原请求。');
      if (detail.busy?.hard) {
        parts.push(`页面仍处于加载状态（${(detail.busy.selectors || []).join('、') || '容器、表单或结果表缺失'}），未放行任何记录。`);
      } else if (detail.busy?.soft) {
        parts.push('页面残留 LOA_loading 且列表未稳定，未放行任何记录。');
      }
      if (!responses.length) {
        parts.push(transport.resources
          ? `观察到${transport.resources}个fetch/XHR资源完成，但未取得可核验的列表响应。`
          : '未捕获到本次点击产生的fetch/XHR请求，页面也没有可复核的加载或结果变化。');
      } else if (!list) {
        const pending = responses.filter(entry => entry.state === 'pending').length;
        parts.push(`捕获${responses.length}个请求，其中仍在等待${pending}个；状态：${responses.map(entry =>
          `${entry.method || '?'} ${entry.endpoint || '?'}=${entry.state}`).join('；')}。`);
      } else {
        parts.push(`响应列表${list.listSize ?? '未知'}条，与当前页身份未完全一致`
          + `（${detail.checks?.reason || '未知原因'}${Number.isInteger(detail.queryMatch?.firstMismatchIndex)
            ? `，首个不一致位置${detail.queryMatch.firstMismatchIndex}` : ''}）。`);
      }
      if (detail.filters?.signatureMatches === false) parts.push('等待期间查询条件被改动。');
      parts.push('诊断已写入台账；未提交任何回复或举报。');
      return parts.join('');
    }
    async function transition(click, options, targetPage, currentTableOnly = false, queryRetry = false) {
      const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };
      let table = safe(() => ReviewDOM.table(true));
      let before = table ? safe(() => ReviewDOM.tableFingerprint()) : null;
      let dataRedrawn = false;
      let loadingObserved = false;
      let queryBusyObserved = false;
      let queryButton;
      let clicked = false;
      let clicks = 0;
      let attempts = 0;
      let evidence = '';
      let acceptance = '';
      let queryMatch = null;
      let lastWait = null;
      const startedAt = new Date().toISOString();
      const responses = queryRetry ? QueryResponse.watch() : null;
      let expectedFilters;
      let checks = { valid: false, reason: 'not_checked' };
      ReviewDOM.resetResidual();
      function conditionChecks() {
        if (ReviewDOM.filterSignature() !== expectedFilters) return { valid: false, reason: 'filters_changed' };
        const page = ReviewDOM.page();
        if (page.number !== 1) return { valid: false, reason: 'not_first_page', page: page.number };
        const filters = JSON.parse(expectedFilters);
        const stars = filters.selected.filter(label => /^[1-5]星$/.test(label)).map(label => Number(label[0]));
        if (!stars.length) return { valid: false, reason: 'no_star_filter' };
        const goodsId = ReviewDOM.goods().value;
        const values = ReviewDOM.groups().map(group => {
          const rec = ReviewDOM.record(group, '');
          return { ...rec, star: ReportDOM.stars(group), replied: ReplyEntry.inspect(group).data.processed };
        });
        const unique = new Set(values.map(rec => rec.key)).size === values.length;
        const valid = unique && values.every(rec => stars.includes(rec.star) &&
          (!goodsId || rec.goodsId === goodsId) && (!filters.selected.includes('未回复') || !rec.replied)) &&
          (values.length > 0 || ReviewDOM.empty());
        return { valid, reason: valid ? 'matching_records' : 'record_conditions_mismatch',
          page: page.number, size: page.size, rows: values.length, stars: values.map(rec => rec.star),
          identities: values.map(({ order, goodsId }) => ({ order, goodsId })) };
      }
      function resultChecks() {
        try {
          const state = loadingState();
          if (state.blocked) return { valid: false, reason: state.details.hard ? 'loading' : 'residual_loading',
            residualStableMs: state.residualStableMs };
          const value = conditionChecks();
          return state.evidence ? { ...value, residualEvidence: state.evidence } : value;
        } catch (error) { return { valid: false, reason: error.code || error.name }; }
      }
      function diagnostics(state = 'waiting') {
        const busy = safe(() => ReviewDOM.busyDetails());
        const current = safe(() => ReviewDOM.table(true) ? ReviewDOM.tableFingerprint() : null);
        const page = safe(() => {
          const value = ReviewDOM.page();
          return { number: value.number, total: value.total, size: value.size,
            nextEnabled: ReviewDOM.canTurn(value.next), prevEnabled: ReviewDOM.canTurn(value.prev) };
        }, { error: 'PAGE_UNREADABLE' });
        const filters = safe(() => ({ signatureMatches: expectedFilters ? ReviewDOM.filterSignature() === expectedFilters : null,
          selected: expectedFilters ? JSON.parse(expectedFilters).selected : null }));
        const tableInfo = safe(() => ({ rows: ReviewDOM.groups().length, empty: ReviewDOM.empty() }));
        return { startedAt, state, clicks, attempts, evidence, acceptance, targetPage: targetPage ?? null,
          currentTableOnly, baseline: before ? { length: before.length } : null,
          current: current ? { length: current.length, changed: current !== before } : null,
          dataRedrawn, loadingObserved, queryBusyObserved,
          busy: busy ? { active: busy.active, hard: busy.hard, soft: busy.soft, rootMissing: busy.rootMissing,
            formMissing: busy.formMissing, tableMissing: busy.tableMissing, placeholder: busy.placeholder,
            selectors: busy.matchedSelectors, visibleCount: busy.visibleCount, records: busy.recordCount,
            samples: busy.samples } : null,
          page, filters, table: tableInfo, checks, queryMatch, queryPending: responses ? responses.pending() : null,
          transport: responses ? responses.transport() : null, wait: lastWait,
          responses: responses ? responses.snapshot() : [], resources: responses ? responses.resources() : [] };
      }
      const observer = new MutationObserver(records => {
        if (!clicked) return;
        for (const record of records) {
          // class/页码的乐观更新不证明新数据已到达；只接受表格内容重绘或明确加载周期。
          if (record.type === 'childList' && table && (table.contains(record.target) || record.target === table) &&
              [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 &&
                (node.matches?.(`${Config.selectors.group}, ${Config.selectors.row}`) ||
                  node.querySelector?.(Config.selectors.group)))) dataRedrawn = true;
          if (record.type === 'attributes' && record.attributeName === 'aria-busy' &&
              record.oldValue === 'true' && record.target.closest?.(Config.rootSelector)) loadingObserved = true;
          if (queryRetry && record.type === 'attributes' && record.target === queryButton &&
              (record.attributeName === 'disabled' && record.oldValue !== null ||
                record.attributeName === 'aria-disabled' && record.oldValue === 'true' ||
                record.attributeName === 'class' && /disabled|loading/i.test(record.oldValue || ''))) {
            queryBusyObserved = true;
          }
        }
      });
      observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true,
        attributes: true, attributeOldValue: true,
        attributeFilter: ['class', 'aria-busy', 'style', 'disabled', 'aria-disabled'] });
      try {
        // 首次查询前缺少结果表不属于加载，不能阻止点击查询。
        const explicitLoading = () => {
          const details = safe(() => ReviewDOM.busyDetails(), null);
          if (!details) return false;
          return Boolean(details.ariaBusy || details.componentLoading || details.placeholder ||
            (details.soft && !details.recordCount));
        };
        const dataReady = () => {
          const current = safe(() => ReviewDOM.table(true));
          evidence = current && (dataRedrawn ? 'table_redrawn' : loadingObserved ? 'loading_cycle'
            : current !== table ? 'table_replaced'
              : safe(() => ReviewDOM.tableFingerprint()) !== before ? 'content_changed' : '');
          if (evidence) return true;
          if (current && queryRetry) {
            const transport = responses.transport();
            const hasList = responses.snapshot().some(entry => entry.state === 'list_response');
            acceptance = transport.pending ? 'request_pending'
              : transport.completed ? 'request_completed' : '';
            if (queryBusyObserved || transport.observed || hasList) {
              checks = resultChecks();
              if (checks.valid) {
                queryMatch = responses.matchDetails(checks.identities, { page: checks.page, size: checks.size });
                if (queryMatch.matched) evidence = 'matching_query_response';
                else if (transport.resourceOnly) evidence = 'resource_completed_current_page';
              }
            }
          }
          return Boolean(evidence);
        };
        const resetBaseline = () => {
          // 点击查询前发生的重绘不属于本次请求；点击前重新建立基准。
          observer.takeRecords();
          table = safe(() => ReviewDOM.table(true));
          before = table ? safe(() => ReviewDOM.tableFingerprint()) : null;
          dataRedrawn = false;
          loadingObserved = false;
          queryBusyObserved = false;
          expectedFilters = ReviewDOM.filterSignature();
        };
        const performClick = () => {
          if (!clicked) resetBaseline();
          queryButton = queryRetry ? ReviewDOM.queryButton() : null;
          responses?.arm();
          ReviewDOM.resetResidual();
          // 同步查询处理器的mutation也属于本次点击。
          clicked = true;
          clicks++;
          click();
          options.onQuery?.(diagnostics());
        };
        const attempt = async () => {
          attempts++;
          options.guard();
          if (!clicked) {
            if (!queryRetry) performClick();
            else {
              if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '查询前出现弹框，未点击查询。');
              await Wait.until(() => {
                const state = ReviewDOM.startupState();
                return state.rootCount === 1 && state.formCount === 1 &&
                  state.queryCount === 1 && state.queryEnabled && !explicitLoading();
              }, { ...options, extension: 'once', description: '等待查询按钮可操作' });
              options.guard();
              if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '查询前出现弹框，未点击查询。');
              performClick();
            }
          }
          if (explicitLoading()) loadingObserved = true;
          // 点击后只观察当前请求，不因“几秒内没有可观察信号”再次点击。
          await Wait.until(() => {
            options.guard();
            const state = loadingState();
            if (state.blocked) {
              if (state.details.active) loadingObserved = true;
              return false;
            }
            if (state.evidence === 'residual_loading_stable') evidence ||= 'residual_loading_stable';
            const ready = dataReady();
            if (queryRetry) options.onQuery?.(diagnostics());
            if (currentTableOnly) return ready;
            const page = ReviewDOM.page();
            return ready && (targetPage === undefined || page.number === targetPage);
          }, { ...options, timeoutMs: Config.resultTimeoutMs, stableMs: 0, extension: 'none',
            retryCodes: ['PAGE_UNREADABLE', 'PAGE_AMBIGUOUS'],
            progress: () => ({ ...loadingProgress(), queryTransport: responses?.transport() || null,
              queryResponses: responses ? responses.snapshot().map(entry =>
                ({ id: entry.id, state: entry.state })) : [] }),
            onWait: wait => { lastWait = { ...wait, phase: 'result' }; },
            description: `等待查询/翻页完成${targetPage ? `（第${targetPage}页）` : ''}` });
          const result = await (currentTableOnly ? currentTableStable(options) : stable(options));
          if (queryRetry) { checks = resultChecks(); options.onQuery?.(diagnostics('completed')); }
          return result;
        };
        return await attempt();
      } catch (error) {
        const query = diagnostics('failed');
        if (queryRetry) {
          checks = resultChecks();
          if (error.code === 'TIMEOUT') {
            // 最外层错误码保持TIMEOUT以兼容既有保护；细分原因写入reasonCode与台账。
            error.reasonCode ||= failureReason(query);
            if (!error.message.startsWith('等待查询/翻页完成')) {
              error.message = `${failureMessage(query, targetPage)}（${error.message}）`;
            }
          }
        }
        error.details = { ...(error.details || {}), reasonCode: error.reasonCode,
          query: { ...query, reasonCode: error.reasonCode, final: diagnostics('failed') } };
        if (queryRetry) options.onQuery?.(diagnostics('failed'));
        throw error;
      } finally {
        observer.disconnect();
        responses?.close();
      }
    }
    async function turn(direction, options) {
      const page = ReviewDOM.page();
      const element = page[direction];
      if (!ReviewDOM.canTurn(element)) return false;
      const expected = page.number + (direction === 'next' ? 1 : -1);
      const click = () => {
        const current = ReviewDOM.page();
        if (current.number !== page.number || !ReviewDOM.canTurn(current[direction])) {
          throw new HelperError('PAGE_CHANGED', '翻页前分页状态变化，已停止。');
        }
        current[direction].click();
      };
      try {
        await transition(click, options, expected);
        return true;
      } catch (error) {
        // 只有当翻页完全没有被受理（无重绘、无加载、页码未变、按钮仍可用）时补点一次。
        const detail = error.details?.query;
        const idle = error.code === 'TIMEOUT' && detail && !detail.dataRedrawn && !detail.loadingObserved &&
          !detail.busy?.active && detail.page?.number === page.number &&
          ReviewDOM.page().number === page.number && ReviewDOM.canTurn(ReviewDOM.page()[direction]);
        if (!idle) throw error;
        options.guard();
        if (ReviewDOM.modals().length) throw error;
        await new Promise((resolve, reject) => {
          const abort = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort);
            reject(new HelperError('CANCELLED', '操作已停止，取消后续重试。')); };
          const timer = setTimeout(() => { options.signal?.removeEventListener('abort', abort);
            try { options.guard(); resolve(); } catch (caught) { reject(caught); } }, Config.retryDelayMs);
          if (options.signal?.aborted) abort();
          else options.signal?.addEventListener('abort', abort, { once: true });
        });
        options.guard();
        // 退避期间晚到的新页仍属于原点击，不能再翻一次。
        if (ReviewDOM.page().number !== page.number) return true;
        await transition(click, options, expected);
        return true;
      }
    }
    async function first(options) {
      let count = 0;
      while (ReviewDOM.page().number > 1) {
        if (++count > Config.maxPages || !await turn('prev', options)) {
          throw new HelperError('CANNOT_RETURN_FIRST', '不能返回查询第一页，已停止。');
        }
      }
    }
    // 每次只读取当前页。身份用于去重及提交前核对，不预采集或跨页找固定记录。
    function nextRecord(seen, batch) {
      const records = ReviewDOM.pageRecords(batch.shop, (error, group) => {
        const page = ReviewDOM.page().number;
        const key = JSON.stringify([batch.star, page, error.code, group.innerText]);
        if (seen.has(key)) return;
        seen.add(key);
        batch.unreadableRows = (batch.unreadableRows || 0) + 1;
        const samples = batch.rowIssues ||= [];
        if (samples.length < 50) samples.push({ page, star: batch.star,
          code: error.code, message: error.message, details: error.details });
      });
      const keys = records.map(rec => rec.key);
      if (new Set(keys).size !== keys.length) {
        throw new HelperError('DUPLICATE_RECORD', '当前页存在重复评价身份，已停止。');
      }
      return records.find(rec => !seen.has(rec.key)) || null;
    }
    return Object.freeze({ currentTableStable, stable, transition,
      query: (click, options, currentTableOnly = false) =>
        transition(click, options, currentTableOnly ? undefined : 1, currentTableOnly, true),
      first, turn, nextRecord });
  })();
  const ReplyEntry = (() => {
    const codes = ['REPLY_ENTRY_MISSING', 'REPLY_ENTRY_DISABLED', 'REPLY_ENTRY_AMBIGUOUS'];
    function inspect(group) {
      const contents = ReviewDOM.all(Config.selectors.content, group)
        .map(wrapper => wrapper.firstElementChild).filter(Boolean);
      const outsideContent = element => element.closest(Config.selectors.group) === group &&
        !contents.some(content => content.contains(element)) &&
        !element.closest(`[class*="logic_appendWrapper"], .goods-id, .evaluation-item-header, ${Config.selectors.modal}`);
      const replies = ReviewDOM.all('[class*="logic_replyWrapper"]', group)
        .filter(element => outsideContent(element) && DOM.visible(element) && ReviewDOM.text(element) &&
          !/^(?:商家回复|暂无回复|未回复|回复中|加载中|正在加载)[：:\s.…]*$/.test(ReviewDOM.text(element)));
      const candidates = ReviewDOM.all('a, button, [role="link"], [role="button"]', group)
        .filter(element => outsideContent(element) && !element.closest('[class*="logic_replyWrapper"]') &&
          DOM.visible(element) && /^回复[\/／]互动$/.test(ReviewDOM.text(element)));
      const processed = replies.length > 0;
      const state = processed ? 'processed' : candidates.length > 1 ? 'ambiguous'
        : !candidates.length ? 'missing' : DOM.enabled(candidates[0]) ? 'ready' : 'disabled';
      return { data: { state, processed, visibleCount: candidates.length,
        enabledCount: candidates.filter(DOM.enabled).length },
      element: state === 'ready' ? candidates[0] : null, candidates };
    }
    function current(rec) {
      const group = ReviewDOM.find(rec);
      if (!group || ReviewDOM.record(group, rec.shop).content !== rec.content || !ReviewDOM.eligible(rec.content)) {
        throw new HelperError('RECORD_CHANGED', '回复前评价身份或正文变化。');
      }
      const header = group.querySelector('.evaluation-item-header');
      if (header && ![4, 5].includes(ReportDOM.stars(group))) {
        throw new HelperError('REPLY_STAR_MISMATCH', '回复前评价星级与4星、5星筛选不一致。');
      }
      return group;
    }
    async function open(rec, batch, options) {
      const budget = options.entryBudget || { remainingMs: (options.timing || Timing.snapshot()).actionTimeoutMs };
      const started = performance.now();
      let signature, lastElement, stableSince, reading;
      let lastNotice = -Infinity;
      rec.entryDiagnostics ||= { version: Config.version, channel: Config.channel, key: rec.key,
        entryClicks: 0, submissionClicked: false, waits: [] };
      const capture = () => {
        rec.entryDiagnostics.last = { ...reading.data, candidates: reading.candidates.slice(0, 4).map(element => ({
          tag: element.tagName, role: element.getAttribute('role'), text: ReviewDOM.text(element),
          outerHTML: element.outerHTML.slice(0, 1000) })) };
      };
      options.step?.('reply_entry', `等待订单${rec.order}的回复入口`);
      try {
        while (true) {
          options.guard();
          if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '回复入口等待时出现弹框。');
          const group = current(rec);
          if (!reading) group.scrollIntoView({ block: 'center', behavior: 'instant' });
          reading = inspect(group);
          const value = JSON.stringify(reading.data);
          if (value !== signature || reading.element !== lastElement) {
            signature = value; lastElement = reading.element; stableSince = performance.now();
          }
          capture();
          const elapsedMs = Math.round(performance.now() - started);
          if (elapsedMs - lastNotice >= 2500) {
            lastNotice = elapsedMs;
            options.onWait?.({ description: '等待当前评价的唯一可用回复入口或已回复状态',
              elapsedMs, timeoutMs: budget.remainingMs, maxTimeoutMs: budget.remainingMs,
              extended: false, observed: reading.data });
          }
          const remaining = budget.remainingMs - (performance.now() - started);
          if (remaining <= 0) {
            const code = reading.data.state === 'ambiguous' ? codes[2]
              : reading.data.state === 'disabled' ? codes[1] : codes[0];
            throw Object.assign(new HelperError(code, '回复入口有限等待后仍不可唯一操作；本条未发送。'),
              { details: rec.entryDiagnostics });
          }
          if (!ReviewDOM.busy() && ['ready', 'processed'].includes(reading.data.state) &&
              performance.now() - stableSince >= Config.stableMs) {
            // 最后一次定位、核验和点击在同一同步片段完成。
            const latest = inspect(current(rec));
            if (JSON.stringify(latest.data) === signature && latest.element === reading.element) {
              if (latest.element) {
                latest.element.click();
                rec.entryDiagnostics.entryClicks++;
                rec.entryDiagnostics.entryClickedAt = new Date().toISOString();
              }
              return latest;
            }
          }
          await new Promise((resolve, reject) => {
            const abort = () => {
              clearTimeout(timer);
              options.signal?.removeEventListener('abort', abort);
              reject(new HelperError('CANCELLED', '批次已停止。'));
            };
            const timer = setTimeout(() => {
              options.signal?.removeEventListener('abort', abort); resolve();
            }, Math.min(Config.pollMs, remaining));
            if (options.signal?.aborted) abort();
            else options.signal?.addEventListener('abort', abort, { once: true });
          });
        }
      } finally {
        const elapsedMs = Math.round(performance.now() - started);
        rec.entryDiagnostics.waits.push({ budgetMs: budget.remainingMs, elapsedMs });
        budget.remainingMs = Math.max(0, budget.remainingMs - elapsedMs);
      }
    }
    return Object.freeze({ inspect, current, open, isLocalFailure: error => codes.includes(error.code) });
  })();

  const Replies = (() => {
    async function submit(rec, batch, options) {
      rec.replyText = batch.templates.replyText;
      options.guard();
      let group = ReviewDOM.find(rec);
      if (!group || ReviewDOM.record(group, batch.shop).content !== rec.content) {
        throw new HelperError('RECORD_CHANGED', '回复前身份或正文变化，已停止。');
      }
      if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '页面已有弹框，请先人工核查。');
      const entry = await ReplyEntry.open(rec, batch, options);
      if (entry.data.processed) { rec.status = 'skipped_already_replied'; return; }
      options.step?.('reply_modal', `核验订单${rec.order}的回复弹框`);
      await Wait.until(() => {
        const modals = ReviewDOM.modals();
        if (!modals.length) return false;
        const title = modals.length === 1 ? ReviewDOM.text(modals[0].querySelector(Config.selectors.modalTitle)) : '';
        if (modals.length > 1 || title && title !== '快捷回复') {
          throw new HelperError('UNEXPECTED_MODAL', '未出现唯一“快捷回复”弹框，已停止。');
        }
        if (title === '快捷回复') Recovery.capture(options, modals[0]);
        return title === '快捷回复' &&
          ReviewDOM.one(Config.selectors.replyInput, '回复输入框', modals[0], true);
      }, { ...options, description: '等待快捷回复弹框及输入框' });
      const input = ReviewDOM.one(Config.selectors.replyInput, '回复输入框', ReviewDOM.modal());
      if (input.value) throw new HelperError('EXISTING_REPLY_TEXT', '弹框已有文字，可能存在历史互动；未覆盖或提交。');
      if (rec.replyText.length > 200 || input.maxLength > 0 && input.maxLength < rec.replyText.length) {
        throw new HelperError('REPLY_TOO_LONG', '统一回复超过输入限制。');
      }
      ReviewDOM.setValue(input, rec.replyText);
      await Wait.until(() => {
        const modal = ReviewDOM.modal();
        const current = ReviewDOM.one(Config.selectors.replyInput, '回复输入框', modal, true);
        const button = ReviewDOM.one(Config.selectors.replyButton, '提交回复按钮', modal, true);
        return current?.value === rec.replyText && button && DOM.enabled(button);
      }, { ...options, description: '核验完整回复文案及提交按钮' });
      await Wait.until(() => !ReviewDOM.successMessages().length,
        { ...options, description: '等待上一条成功提示消失' });

      // 观察文本变化和新节点。仅在本次click之后读取证据，排除上一条提示。
      let armed = false;
      let successEvidence = '';
      const allowGlobalSuccess = !batch.requireRecordEvidence;
      const evidenceObserver = new MutationObserver(() => {
        if (armed && allowGlobalSuccess && ReviewDOM.successMessages().length) successEvidence = 'fresh_reply_success';
      });
      evidenceObserver.observe(document.body, { subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
      let submitted = false;
      try {
        options.guard();
        group = ReviewDOM.find(rec);
        if (!group || ReviewDOM.record(group, batch.shop).content !== rec.content ||
            !ReviewDOM.eligible(rec.content)) throw new HelperError('RECORD_CHANGED', '提交前评价身份或全文不一致。');
        const modal = ReviewDOM.modal();
        const current = ReviewDOM.one(Config.selectors.replyInput, '回复输入框', modal);
        const button = ReviewDOM.one(Config.selectors.replyButton, '提交回复按钮', modal);
        if (current.value !== rec.replyText || !DOM.enabled(button)) {
          throw new HelperError('REPLY_NOT_READY', '提交前文案或按钮状态改变。');
        }
        const previousStatus = rec.status;
        rec.status = 'submitting';
        try {
          const original = await Ledger.submission(rec, 'submitting');
          try {
            options.guard();
            ReplyEntry.current(rec);
            if (ReviewDOM.modal() !== modal ||
                ReviewDOM.text(modal.querySelector(Config.selectors.modalTitle)) !== '快捷回复' ||
                ReviewDOM.one(Config.selectors.replyButton, '提交回复按钮', modal, true) !== button ||
                ReviewDOM.one(Config.selectors.replyInput, '回复输入框', modal, true) !== current ||
                !DOM.enabled(button) || current.value !== rec.replyText) {
              throw new HelperError('RECORD_CHANGED', '保存防重记录期间，评价或弹框发生变化。');
            }
          } catch (error) {
            await Ledger.release(rec, original);
            throw error;
          }
        } catch (error) { rec.status = previousStatus; throw error; }
        submitted = true;
        armed = true;
        rec.entryDiagnostics.submissionClicked = true;
        rec.entryDiagnostics.submissionClickedAt = new Date().toISOString();
        button.click(); // 持久化状态后仅提交一次；未知结果禁止自动重发。
        await Wait.until(() => {
          if (allowGlobalSuccess && ReviewDOM.successMessages().length) successEvidence = 'fresh_reply_success';
          if (ReviewDOM.replyEcho(rec)) successEvidence = 'record_reply_echo';
          return (successEvidence === 'record_reply_echo' ||
            successEvidence && !ReviewDOM.modals().length) ? successEvidence : false;
        }, { ...options, timeoutMs: Config.submissionTimeoutMs, stableMs: 0,
          description: '等待本次回复成功证据' });
        await Ledger.submission(rec, 'confirmed', successEvidence);
        Ledger.saveBatch(batch);
        Actions.update({ message: `已检查${batch.summary.checked}条；确认回复${batch.summary.replied}条；跳过${batch.summary.skipped}条。` });
        await Wait.until(() => !ReviewDOM.modals().length,
          { ...options, description: '等待已成功回复的弹框关闭' });
        await Results.stable(options);
      } catch (error) {
        if (submitted && rec.status !== 'confirmed') {
          batch.requireRecordEvidence = true; // 后续全局提示可能属于本条迟到响应，改用记录级证据。
          rec.submissionDiagnostics = { observedAt: new Date().toISOString(),
            modalCount: ReviewDOM.modals().length, successEvidence,
            waitError: { code: error.code || error.name, message: error.message, details: error.details } };
          await Ledger.submission(rec, 'submitted_unverified', error.code || error.message);
          Ledger.saveBatch(batch);
          throw Object.assign(new HelperError('SUBMITTED_UNVERIFIED',
            `订单${rec.order}已发出一次回复，结果待核验；不重复发送，页面可操作时继续其他评价。`),
          { details: rec.submissionDiagnostics });
        }
        throw error;
      } finally {
        evidenceObserver.disconnect();
      }
    }
    return Object.freeze({ submit });
  })();

  const Rating = (() => {
    const iconSelector = '[data-testid="beast-core-icon-star_filled"]';
    // 图标形状并不代表分数；同一种实心SVG也可能被画成灰色，或在裁切层中隐藏。
    function fraction(icon, root) {
      const original = icon.getBoundingClientRect();
      if (!DOM.visible(icon)) return 0;
      let left = original.left, right = original.right, top = original.top, bottom = original.bottom;
      for (let node = icon; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (Number(style.opacity) < 0.95) return 0;
        if (node !== icon) {
          const box = node.getBoundingClientRect();
          if (/^(hidden|clip|auto|scroll)$/.test(style.overflowX)) {
            left = Math.max(left, box.left); right = Math.min(right, box.right);
          }
          if (/^(hidden|clip|auto|scroll)$/.test(style.overflowY)) {
            top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom);
          }
        }
        if (node === root) break;
      }
      return Math.round(Math.max(0, right - left) * Math.max(0, bottom - top)
        / (original.width * original.height) * 1000) / 1000;
    }
    function color(value) {
      const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(value);
      if (!match || Number(match[4] ?? 1) < 0.95) return 'unknown';
      const [r, g, b] = match.slice(1, 4).map(Number);
      if (r >= 140 && r - g >= 45 && r - b >= 45) return 'active';
      if (Math.min(r, g, b) >= 80 && Math.max(r, g, b) - Math.min(r, g, b) <= 15) return 'inactive';
      return 'unknown';
    }
    function iconState(icon, root) {
      const visibleFraction = fraction(icon, root);
      const shapes = ReviewDOM.all('path, polygon, rect, circle, use', icon);
      const paints = (shapes.length ? shapes : [icon]).map(shape => {
        const style = getComputedStyle(shape);
        return style.fill === 'none' ? style.stroke : style.fill;
      });
      const states = paints.map(color);
      const state = visibleFraction === 0 ? 'hidden' : visibleFraction < 0.98 ? 'partial'
        : states.every(value => value === 'active') ? 'active'
        : states.every(value => value === 'inactive') ? 'inactive' : 'unknown';
      return { state, visibleFraction, paints, color: getComputedStyle(icon).color };
    }
    function read(root) {
      const rates = root.matches('[data-testid="beast-core-rate"]') ? [root]
        : ReviewDOM.all('[data-testid="beast-core-rate"]', root).filter(DOM.visible);
      const result = { value: null, source: null, issue: '', rateCount: rates.length,
        svgCount: 0, visibleSvgCount: 0, declared: [], itemClasses: [], icons: [] };
      if (rates.length > 1) return { ...result, svgCount: ReviewDOM.all(iconSelector, root).length,
        issue: 'multiple_rating_controls' };
      const area = rates[0] || root;
      const icons = ReviewDOM.all(iconSelector, area);
      const states = icons.map(icon => iconState(icon, area));
      result.svgCount = icons.length;
      result.visibleSvgCount = states.filter(icon => icon.visibleFraction > 0).length;
      result.icons = states.slice(0, 12);
      const items = ReviewDOM.all('li', area).filter(DOM.visible);
      result.itemClasses = items.slice(0, 5).map(item => String(item.className).slice(0, 200));
      const candidates = [];
      if (rates.length) {
        const values = [area, ...ReviewDOM.all('[role="slider"][aria-valuenow]', area).filter(DOM.visible)];
        for (const element of values) {
          for (const attribute of ['aria-valuenow', 'data-score', 'data-value']) {
            if (!element.hasAttribute(attribute)) continue;
            const raw = element.getAttribute(attribute);
            result.declared.push({ attribute, raw });
            if (!/^[1-5](?:\.0+)?$/.test(raw)) return { ...result, issue: 'invalid_declared_score' };
            candidates.push({ source: attribute, value: Number(raw) });
          }
        }
      }
      if (items.some(item => /(?:^|\s)Rate_iconHalf_/.test(item.className))) {
        return { ...result, issue: 'partial_star' };
      }
      const full = items.filter(item => /(?:^|\s)Rate_iconFull_/.test(item.className)).length;
      if (full && items.length <= 5) candidates.push({ source: 'full_star_classes', value: full });
      // 有双层图标时按每个li去重；完整红色层优先于下方灰色背景层。
      const slots = items.length ? items.map(item => icons.map((icon, index) =>
        item.contains(icon) ? states[index].state : null).filter(Boolean)) : states.map(icon => [icon.state]);
      const painted = slots.filter(slot => slot.some(state => state !== 'hidden'))
        .map(slot => slot.includes('partial') ? 'partial'
        : slot.includes('active') ? 'active' : slot.includes('inactive') ? 'inactive' : 'unknown');
      if (painted.includes('partial')) return { ...result, issue: 'partial_star' };
      if (painted.length && painted.length <= 5 &&
          painted.every(state => ['active', 'inactive'].includes(state))) {
        candidates.push({ source: 'painted_stars', value: painted.filter(state => state === 'active').length });
      }
      if (!candidates.length) return { ...result, issue: 'score_unreadable' };
      if (new Set(candidates.map(candidate => candidate.value)).size !== 1) {
        return { ...result, issue: 'conflicting_score_evidence', candidates };
      }
      if (!Number.isInteger(candidates[0].value) || candidates[0].value < 1 || candidates[0].value > 5) {
        return { ...result, issue: 'score_not_ready' };
      }
      return { ...result, ...candidates[0] };
    }
    return Object.freeze({ read });
  })();

  const ReportEntry = (() => {
    const interactive = 'a, button, [role="link"], [role="button"]';
    const regionSelector = '[data-tracking-click-viewid="report"]';
    const cellSelector = 'td, [role="cell"], [data-testid="beast-core-table-td"]';
    const localCodes = ['REPORT_ENTRY_MISSING', 'REPORT_ENTRY_DISABLED',
      'REPORT_ENTRY_AMBIGUOUS', 'REPORT_ENTRY_CONFLICT'];

    function inspect(group) {
      const rows = ReviewDOM.all(Config.selectors.row, group)
        .filter(row => row.closest(Config.selectors.group) === group);
      const row = rows.length === 1 ? rows[0] : null;
      const belongs = element => row?.contains(element) &&
        element.closest(Config.selectors.group) === group &&
        !element.closest(`${Config.selectors.content}, [class*="logic_appendWrapper"], .goods-id, .evaluation-item-header, ${Config.selectors.modal}`);
      const regions = row ? ReviewDOM.all(regionSelector, row).filter(belongs) : [];
      // 原定位清单中的“操作”单元格同时含查看订单或回复/互动。
      // 不使用整条记录、正文文本、列序号或页面级文字搜索猜测操作区。
      const markers = row ? ReviewDOM.all(interactive, row).filter(element => belongs(element) && DOM.visible(element) &&
        (/^回复[\/／]互动$/.test(ReviewDOM.text(element)) ||
          element.getAttribute('data-tracking-click-viewid') === 'view_order')) : [];
      const cells = [...new Set(markers.map(element => element.closest(cellSelector))
        .filter(cell => cell && row.contains(cell) && cell.closest(Config.selectors.row) === row &&
          !cell.querySelector(`${Config.selectors.content}, .goods-id`)))];
      const exact = element => belongs(element) && ReviewDOM.text(element) === '举报';
      const primary = row ? ReviewDOM.all(Config.selectors.reportLink, row).filter(exact) : [];
      const fallback = [...new Set([...regions, ...cells].flatMap(region =>
        ReviewDOM.all(interactive, region).filter(exact)))];
      const candidates = [...new Set([...primary, ...fallback])];
      const visible = candidates.filter(DOM.visible);
      const enabled = visible.filter(DOM.enabled);
      // 即使操作区无法识别，可见的同行举报控件也足以否决“入口已消失”的成功证据。
      const unscoped = row ? ReviewDOM.all(interactive, row)
        .filter(element => exact(element) && DOM.visible(element) && !candidates.includes(element)) : [];
      const headers = ReviewDOM.all('.evaluation-item-header', group).filter(DOM.visible);
      const statusTexts = headers.length === 1 ? [...new Set(ReviewDOM.all('*', headers[0])
        .filter(element => DOM.visible(element) &&
          /^(?:已举报[，,]\s*待审核|举报成功[，,]\s*不计入店铺考核|举报失败[，,]\s*经平台审核不符合举报要求)$/.test(ReviewDOM.text(element)))
        .map(ReviewDOM.text))] : [];
      const regionalStatus = regions.filter(DOM.visible).some(region =>
        /^(?:已举报|举报处理中|举报成功)$/.test(ReviewDOM.text(region)));
      const hasStatus = statusTexts.length === 1 || regionalStatus;
      const linkCount = visible.length + unscoped.length;
      const conflict = statusTexts.length > 1 || hasStatus && linkCount > 0;
      const processed = hasStatus && linkCount === 0 && !conflict;
      const state = conflict ? 'conflict' : processed ? 'processed'
        : visible.length > 1 ? 'ambiguous' : visible.length === 1 && enabled.length === 1 ? 'ready'
          : visible.length === 1 ? 'disabled' : 'missing';
      const data = { state, rowCount: rows.length, operationCellCount: cells.length,
        regionCount: regions.length, primaryCount: primary.length,
        fallbackCount: fallback.length, candidateCount: candidates.length,
        visibleCount: visible.length, enabledCount: enabled.length, unscopedVisibleCount: unscoped.length,
        linkCount, headerCount: headers.length, statusText: statusTexts.join(' | '),
        rejected: statusTexts.length === 1 && /^举报失败[，,]/.test(statusTexts[0]),
        regionalStatus, conflict, processed,
        source: visible.length === 1 ? primary.includes(visible[0]) ? 'primary' : 'operation_fallback' : '' };
      return { data, element: state === 'ready' ? enabled[0] : null, candidates,
        regions: [...new Set([...regions, ...cells])], headers };
    }

    function snapshot(rec, reading) {
      const attributes = element => Object.fromEntries(['role', 'class', 'data-testid',
        'data-tracking-click-viewid', 'data-tracking-viewid', 'aria-disabled', 'disabled']
        .filter(name => element.hasAttribute(name)).map(name => [name, element.getAttribute(name).slice(0, 250)]));
      const fragment = element => ({ text: ReviewDOM.text(element).slice(0, 600),
        outerHTML: element.outerHTML.slice(0, 4000) });
      return { ...reading.data, candidates: reading.candidates.slice(0, 8).map(element => ({
        tag: element.tagName, text: ReviewDOM.text(element).slice(0, 100),
        visible: DOM.visible(element), enabled: DOM.enabled(element), attributes: attributes(element) })),
        headers: reading.headers.slice(0, 2).map(fragment),
        operations: reading.regions.slice(0, 3).map(fragment), key: rec.key, star: rec.star };
    }
    function errorFor(reading) {
      const codes = { missing: 'REPORT_ENTRY_MISSING', disabled: 'REPORT_ENTRY_DISABLED',
        ambiguous: 'REPORT_ENTRY_AMBIGUOUS', conflict: 'REPORT_ENTRY_CONFLICT' };
      const descriptions = { missing: '举报入口未出现或操作区无法确认', disabled: '举报入口仍不可点击',
        ambiguous: '存在多个举报入口', conflict: '已举报状态与可见举报入口冲突' };
      return new HelperError(codes[reading?.data.state] || 'REPORT_ENTRY_MISSING',
        `${descriptions[reading?.data.state] || '举报入口未就绪'}；已完成有限等待。`);
    }
    async function open(rec, batch, options) {
      const budget = options.entryBudget || { remainingMs: (options.timing || Timing.snapshot()).actionTimeoutMs };
      const started = performance.now();
      let last;
      let signature;
      let lastElement;
      let scrolledGroup;
      const diagnostic = rec.entryDiagnostics ||= {
        version: Config.version, channel: Config.channel, batchVersion: batch.version,
        key: rec.key, order: rec.order, goodsId: rec.goodsId, time: rec.time, star: rec.star,
        entryClicks: 0, submissionClicked: false, waits: [] };
      const attempt = { startedAt: new Date().toISOString(), budgetMs: Math.round(budget.remainingMs) };
      diagnostic.waits.push(attempt);
      options.step?.('report_entry', `等待${rec.star}星订单${rec.order}的举报入口`);
      const save = (decision, includeDOM = false) => {
        attempt.elapsedMs = Math.round(performance.now() - started);
        diagnostic.decision = decision;
        diagnostic.observedAt = new Date().toISOString();
        if (last) diagnostic.last = includeDOM ? snapshot(rec, last) : last.data;
      };
      try {
        if (budget.remainingMs <= 0) throw errorFor(last);
        let fresh;
        while (true) {
          const remainingMs = budget.remainingMs - (performance.now() - started);
          if (remainingMs <= 0) throw errorFor(last);
          await Wait.until(() => {
            if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '等待举报入口期间出现弹框，需核验现场。');
            if (ReviewDOM.busy()) { signature = undefined; return false; }
            const group = ReportDOM.current(rec, rec.star);
            if (group !== scrolledGroup) {
              group.scrollIntoView({ block: 'center', behavior: 'instant' });
              scrolledGroup = group;
            }
            last = inspect(group);
            const current = JSON.stringify(last.data);
            const changed = current !== signature || last.element !== lastElement;
            signature = current;
            lastElement = last.element;
            save('waiting');
            if (changed) return false;
            return last.data.processed || last.element;
          }, { ...options, timeoutMs: remainingMs, stableMs: Config.stableMs,
            progress: undefined, description: '等待当前评价的唯一可用举报入口或已处理状态',
            onWait: wait => {
              save('waiting');
              options.onWait?.({ ...wait, observed: last?.data });
            } });
          options.guard?.();
          if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '举报入口操作前出现弹框，需核验现场。');
          // 稳定等待之后再读取一次，所有点击使用新定位的同一记录。
          fresh = inspect(ReportDOM.current(rec, rec.star));
          if (JSON.stringify(fresh.data) !== signature || fresh.element !== lastElement) {
            last = fresh;
            signature = undefined;
            continue;
          }
          break;
        }
        last = fresh;
        save(last.data.processed ? 'already_processed' : 'ready', true);
        if (!last.data.processed) {
          // 最后读取、核验与点击在同一同步片段完成；调用者await恢复后不再点击旧引用。
          options.guard?.();
          diagnostic.entryClicks++;
          diagnostic.entryClickedAt = new Date().toISOString();
          last.element.click();
          const modals = ReviewDOM.modals();
          if (modals.length === 1 && ReviewDOM.text(modals[0].querySelector(Config.selectors.modalTitle)) === '举报该评价') {
            Recovery.capture(options, modals[0]);
          }
        }
        return last;
      } catch (error) {
        if (error.code === 'TIMEOUT') {
          // 超时的最后一刻再核验；不把身份改变、页面忙碌、弹框或急停转成普通缺入口。
          options.guard?.();
          if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '举报入口超时时出现弹框，需核验现场。');
          if (!ReviewDOM.busy()) last = inspect(ReportDOM.current(rec, rec.star));
          const entryError = errorFor(last);
          entryError.details = error.details;
          error = entryError;
        }
        save(error.code || 'failed', true);
        error.details = { ...(error.details || {}), entry: diagnostic };
        throw error;
      } finally {
        budget.remainingMs = Math.max(0, budget.remainingMs - (performance.now() - started));
        attempt.elapsedMs = Math.round(performance.now() - started);
        attempt.remainingMs = Math.round(budget.remainingMs);
      }
    }
    return Object.freeze({ inspect, open, isLocalFailure: error => localCodes.includes(error.code) });
  })();

  const ReportDOM = (() => {
    const starLabels = ['1星', '2星', '3星', '4星', '5星'];
    const eligible = (rec, strategy) => strategy === 'unconditional'
      ? Config.reportStars.some(label => Number(label[0]) === rec.star)
      : rec.content === Config.reportContent;
    async function toggle(label, selected, options) {
      return Recovery.filter(label, selected, options);
    }
    async function selectStar(label, options) {
      for (const other of starLabels.filter(value => value !== label)) {
        const element = DOM.resolve(other);
        if (element && DOM.selected(element)) await toggle(other, false, options);
      }
      // 举报不限回复状态；清除自动回复模式遗留的限制。
      for (const replyState of ['未回复', '已回复']) {
        const element = DOM.resolve(replyState);
        if (element && DOM.selected(element)) await toggle(replyState, false, options);
      }
      await toggle(label, true, options);
      if (starLabels.some(other => other !== label && DOM.resolve(other) && DOM.selected(DOM.resolve(other))) ||
          ['未回复', '已回复'].some(other => DOM.resolve(other) && DOM.selected(DOM.resolve(other)))) {
        throw new HelperError('CONFLICTING_FILTERS', '举报星级或回复状态筛选有冲突，已停止。');
      }
    }
    function stars(group) {
      const header = group.querySelector('.evaluation-item-header') || group;
      return Rating.read(header).value;
    }
    function current(rec, star) {
      const group = ReviewDOM.find(rec);
      if (!group || ReviewDOM.record(group, rec.shop).content !== rec.content ||
          !eligible(rec, rec.strategy) || stars(group) !== star) {
        throw new HelperError('REPORT_RECORD_CHANGED', '举报前评价身份、正文或星级变化，已停止。');
      }
      return group;
    }
    function inspectModal(rec, star, stage) {
      const modals = ReviewDOM.modals();
      const element = modals.length === 1 ? modals[0] : null;
      const title = element ? ReviewDOM.text(element.querySelector(Config.selectors.modalTitle)) : '';
      const details = element ? ReviewDOM.all(Config.selectors.reportDetail, element).filter(DOM.visible) : [];
      const rating = element ? Rating.read(element) : null;
      const data = { stage, expectedContent: rec.content,
        actualContent: details.length === 1 ? details[0].innerText : null,
        expectedStar: star, actualStar: rating?.value ?? null, modalCount: modals.length,
        modalTitle: title, detailCount: details.length, rating };
      rec.reportDiagnostics = { ...data, observedAt: new Date().toISOString() };
      return { element, data, matches: Boolean(element && title === '举报该评价' &&
        details.length === 1 && data.actualContent === rec.content && rating.value === star) };
    }
    function modalError(data) {
      let code, message;
      if (data.modalCount !== 1 || data.modalTitle !== '举报该评价') {
        code = 'UNEXPECTED_REPORT_MODAL'; message = '未出现唯一“举报该评价”弹框，已停止。';
      } else if (data.detailCount > 1 || data.rating?.rateCount > 1) {
        code = 'DOM_NOT_UNIQUE'; message = '举报弹框正文或评分控件不唯一。';
      } else if (data.actualContent !== null && data.actualContent !== data.expectedContent) {
        code = 'REPORT_MODAL_CONTENT_MISMATCH'; message = '举报弹框正文与列表原文不符；实际值已保存到台账。';
      } else if (data.actualStar !== null && data.actualStar !== data.expectedStar) {
        code = 'REPORT_MODAL_STAR_MISMATCH';
        message = `举报弹框星级不符：预期${data.expectedStar}星，实际${data.actualStar}星。`;
      } else if (data.actualContent === null) {
        code = 'REPORT_MODAL_NOT_READY'; message = '举报弹框正文未加载完成；读取状态已保存到台账。';
      } else {
        code = 'REPORT_MODAL_STAR_UNREADABLE'; message = '无法确认举报弹框实际星级；图标和评分状态已保存到台账。';
      }
      return Object.assign(new HelperError(code, message), { details: data });
    }
    function modal(rec, star, stage = 'form_check') {
      const reading = inspectModal(rec, star, stage);
      if (!reading.matches) throw modalError(reading.data);
      return reading.element;
    }
    async function waitModal(rec, star, options, stage, ready = () => true) {
      let signature;
      try {
        return await Wait.until(() => {
          const reading = inspectModal(rec, star, stage);
          if (reading.data.modalCount > 1 || reading.data.modalTitle &&
              reading.data.modalTitle !== '举报该评价' || reading.data.detailCount > 1 ||
              reading.data.rating?.rateCount > 1) throw modalError(reading.data);
          if (reading.element && reading.data.modalTitle === '举报该评价') Recovery.capture(options, reading.element);
          const current = JSON.stringify(reading.data);
          if (current !== signature) { signature = current; return false; }
          return reading.matches && ready(reading.element) && reading.element;
        }, { ...options, description: '等待举报弹框正文、星级和表单状态稳定' });
      } catch (error) {
        const data = rec.reportDiagnostics;
        if (error.code === 'TIMEOUT' && data && (!data.modalCount || data.modalCount === 1 && !data.modalTitle)) {
          throw Object.assign(new HelperError('REPORT_MODAL_NOT_READY', '本次举报弹框尚未打开或标题尚未加载。'),
            { details: { ...data, wait: error.details?.wait } });
        }
        if (error.code === 'TIMEOUT' && data && (data.actualContent !== data.expectedContent ||
            data.actualStar !== data.expectedStar)) throw modalError(data);
        if (data && !error.details) error.details = data;
        throw error;
      }
    }
    function reason(element, optional = false) {
      const labels = ReviewDOM.all(Config.selectors.reportReason, element)
        .filter(label => DOM.visible(label) && ReviewDOM.text(label) === Config.reportReason &&
          label.querySelector('input[data-tracking-viewid="bad_peer_reviews"]'));
      if (!labels.length && optional) return null;
      if (labels.length !== 1) throw Object.assign(
        new HelperError('REPORT_REASON_UNAVAILABLE', '同行恶意差评选项不可唯一定位。'),
        { details: { reasonCount: labels.length } });
      return labels[0];
    }
    function reasonSelected(element) {
      const label = reason(element);
      return label.dataset.checked === 'true' && label.querySelector('input').checked;
    }

    const noticeSelector = '[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"], '
      + '[data-testid*="alert"], [data-testid*="toast"], [data-testid*="message"], [data-testid*="form-error"]';
    const day = '(?:今日|今天|当日|当天|本日|每日)';
    const count = '(?:次数|数量|额度|配额)';
    const exhausted = '(?:已(?:经)?(?:达到|达|超过|超出)(?:平台|每日)?上限|已(?:经)?(?:用完|用尽|耗尽)|用完了)';
    const limitText = new RegExp(`^(?:(?:您(?:的)?|当前(?:账号|店铺)(?:的)?)?${day}(?:的|可)?举报${count}?${exhausted}`
      + `|(?:您(?:的)?)?已(?:经)?(?:达到|达|超过|超出)${day}(?:的)?举报${count}?上限`
      + `|(?:您(?:的)?)?举报${count}已(?:经)?(?:达到|达|超过|超出)${day}上限`
      + `|(?:您(?:的)?)?举报${count}${exhausted}[，,。！!；;：:]?请?(?:于)?(?:明天|明日)(?:再试|重试|再举报))`
      + '(?:[，,。！!；;：:]|$)');
    function limitMessage(text) {
      if (typeof text !== 'string' || text.length > 500) return '';
      const normalized = text.replace(/\s+/g, '').replace(/^(?:举报失败|举报未受理|提交举报失败|温馨提示)[：:]/, '');
      return limitText.test(normalized) ? text : '';
    }
    function watchDailyLimit() {
      let details;
      let lastScan = -Infinity;
      const remember = (evidence, source) => { details ||= { evidence, source }; };
      const read = () => {
        if (details) return;
        lastScan = performance.now();
        const modal = ReviewDOM.modals().find(element =>
          ReviewDOM.text(element.querySelector(Config.selectors.modalTitle)) === '举报该评价');
        const candidates = ReviewDOM.all(noticeSelector);
        // 弹框内兼容无语义属性的文本，排除评价原文和表单值。
        if (modal) candidates.unshift(...ReviewDOM.all('p, span, div', modal).filter(element => !element.childElementCount));
        for (const element of candidates) {
          if (element.closest(`${Config.selectors.group}, .comment-content, #${Config.panelId}, label, button, textarea`) ||
              element.querySelector(`${Config.selectors.group}, .comment-content, textarea`)) continue;
          const message = limitMessage(ReviewDOM.text(element));
          if (message && DOM.visible(element)) {
            remember(message, modal?.contains(element) ? 'report_dialog' : 'page_notice');
            return;
          }
        }
      };
      const watched = `${noticeSelector}, ${Config.selectors.modal}`;
      const insideNotice = node => (node.nodeType === 1 ? node : node.parentElement)?.closest(watched);
      const containsNotice = node => node.nodeType === 1 && (node.matches(watched) || node.querySelector(watched));
      const onChanges = changes => {
        if (!details && changes.some(change => insideNotice(change.target) ||
            change.type === 'attributes' && containsNotice(change.target) || [...change.addedNodes].some(containsNotice))) read();
      };
      const observer = new MutationObserver(onChanges);
      observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'role', 'aria-live', 'data-testid'] });
      return {
        check: () => {
          onChanges(observer.takeRecords());
          if (performance.now() - lastScan >= Config.pollMs) read();
          if (details) throw Object.assign(new HelperError('REPORT_DAILY_LIMIT_REACHED', details.evidence), { details });
        },
        response: (body, status, source) => {
          if (!body || Array.isArray(body) || typeof body !== 'object' || [true, 1].includes(body.success)) return;
          const code = body.error_code ?? body.errorCode ?? body.code;
          if ([0, '0', 200, '200'].includes(code) || code == null && body.success !== false && status < 400) return;
          const message = [body.error_msg, body.errorMsg, body.message, body.msg].map(limitMessage).find(Boolean);
          if (message) remember(message, source);
        },
        close: () => observer.disconnect(),
      };
    }
    const reasonEnabled = label => DOM.enabled(label) && DOM.enabled(label.querySelector('input'));
    // 等待同一个弹框的选项恢复；持续禁用只代表该选项不可用。
    function reasonDisabledStable(modal, options) {
      const labels = ReviewDOM.all(Config.selectors.reportReason, modal)
        .filter(label => DOM.visible(label) && ReviewDOM.text(label) === Config.reportReason &&
          label.querySelector('input[data-tracking-viewid="bad_peer_reviews"]'));
      if (labels.length !== 1) return Promise.resolve(null);
      const label = labels[0];
      const disabled = () => {
        const input = label.querySelector('input');
        return Boolean(input) && !reasonEnabled(label);
      };
      if (!disabled()) return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        const started = performance.now();
        let settled = false;
        let observer = null;
        let timer = null;
        let guardTimer = null;
        const onAbort = () => finish(null, new HelperError('CANCELLED', '操作已停止，取消后续重试。'));
        const finish = (value, error) => {
          if (settled) return;
          settled = true;
          observer?.disconnect();
          if (timer !== null) clearInterval(timer);
          if (guardTimer !== null) clearTimeout(guardTimer);
          options.signal?.removeEventListener('abort', onAbort);
          if (error) reject(error);
          else resolve(value);
        };
        const check = () => {
          try {
            if (settled) return;
            options.guard?.();
            const modals = ReviewDOM.modals();
            if (modals.length !== 1 || modals[0] !== modal || !label.isConnected) return finish(null);
            const elapsed = performance.now() - started;
            // 禁用只是渲染/校验延迟：恢复可点击就交回正常提交流程，不判上限也不重开弹框。
            if (!disabled()) return finish({ state: 'recovered', waitedMs: Math.round(elapsed) });
            if (elapsed >= Config.reasonDisabledStableMs) {
              finish({ state: 'unavailable', stableMs: Math.round(elapsed) });
            }
          } catch (error) { finish(null, error); }
        };
        if (options.signal?.aborted) { settled = true; reject(new HelperError('CANCELLED', '操作已停止，取消后续重试。')); return; }
        observer = new MutationObserver(check);
        timer = setInterval(check, Config.pollMs);
        guardTimer = setTimeout(() => finish(null), Config.actionTimeoutMs * 3);
        options.signal?.addEventListener('abort', onAbort, { once: true });
        observer.observe(label, { attributes: true, subtree: true,
          attributeFilter: ['disabled', 'class', 'aria-disabled', 'data-checked', 'style'] });
        check();
      });
    }
    function acceptedStatus(group) {
      const entry = ReportEntry.inspect(group).data;
      return { accepted: Boolean(entry.statusText) && entry.processed && !entry.rejected,
        rejected: entry.processed && entry.rejected, text: entry.statusText,
        headerCount: entry.headerCount, linkCount: entry.linkCount, conflict: entry.conflict,
        entryState: entry.state };
    }
    function submissionState(rec, freshSuccess = false) {
      const data = { stage: 'after_submit', key: rec.key, modalCount: ReviewDOM.modals().length,
        freshSuccess, rowFound: false, contentMatches: false, expectedStar: rec.star,
        actualStar: null, status: null, rowError: null,
        notices: [...new Set(ReviewDOM.all('[role="alert"], [role="status"], [data-testid*="toast"], [data-testid*="message"]')
          .filter(DOM.visible).map(ReviewDOM.text).filter(Boolean))].slice(0, 8).map(value => value.slice(0, 500)) };
      try {
        const group = ReviewDOM.find(rec);
        if (group) {
          data.rowFound = true;
          data.contentMatches = ReviewDOM.record(group, rec.shop).content === rec.content;
          data.actualStar = stars(group);
          data.status = acceptedStatus(group);
        }
      } catch (error) {
        data.rowError = { code: error.code || error.name, message: error.message, details: error.details };
      }
      if (!data.rowFound) data.list = ReviewDOM.listDiagnostics();
      data.evidence = data.modalCount === 0 && data.contentMatches &&
        data.actualStar === rec.star && data.status?.accepted ? 'record_report_accepted'
        : data.modalCount === 0 && data.contentMatches && data.actualStar === rec.star &&
          data.status?.rejected ? 'record_report_rejected'
        : data.modalCount === 0 && freshSuccess && !data.status?.conflict && !data.status?.rejected && !data.rowError
          ? 'fresh_report_success' : '';
      return data;
    }
    function evidenceSignature(reading) {
      // 全局通知仅作诊断，不能使同一评价的稳定受理状态持续失效。
      const { notices, ...evidence } = reading;
      return evidence;
    }
    function diagnostics(rec, reading) {
      const data = { ...reading, observedAt: new Date().toISOString() };
      try {
        const group = ReviewDOM.find(rec);
        if (group) {
          const fragment = element => ({ text: ReviewDOM.text(element).slice(0, 1500),
            outerHTML: element.outerHTML.slice(0, 16000) });
          data.rowDOM = {
            outerHTML: group.outerHTML.slice(0, 24000),
            headers: ReviewDOM.all('.evaluation-item-header', group).filter(DOM.visible).slice(0, 3).map(fragment),
            reportRegions: ReviewDOM.all('[data-tracking-click-viewid="report"]', group)
              .filter(DOM.visible).slice(0, 3).map(fragment),
          };
        }
      } catch (error) {
        data.diagnosticError = { code: error.code || error.name, message: error.message };
      }
      return data;
    }
    function reported(group) {
      return ReportEntry.inspect(group).data.processed;
    }
    function successMessages() {
      return ReviewDOM.all('div, span, p, [role="status"], [role="alert"]').filter(element =>
        DOM.visible(element) && /^举报成功[！!。]?$/.test(ReviewDOM.text(element)) &&
        !element.closest(Config.selectors.table) && !element.closest(Config.selectors.modal) &&
        !element.querySelector('input, textarea'));
    }
    return Object.freeze({ eligible, toggle, selectStar, stars, current, modal, waitModal, reason,
      reasonSelected, reasonEnabled, reasonDisabledStable, watchDailyLimit, reported, acceptedStatus, submissionState, evidenceSignature,
      diagnostics, successMessages });
  })();

  async function reconcileAttempts(batch, options, observed, uncertain, writeEntries, rememberInconclusive = true) {
    if (!uncertain.length) return [];
    const byId = new Map(uncertain.map(entry => [entry.id, entry]));
    let signature;
    const observations = await Wait.until(() => {
      if (ReviewDOM.busy()) { signature = undefined; return false; }
      const values = uncertain.map(entry => ({ id: entry.id,
        reading: ReportDOM.submissionState({ ...entry, content: entry.content ?? Config.reportContent }) }));
      const current = JSON.stringify(values.map(({ id, reading }) =>
        ({ id, reading: ReportDOM.evidenceSignature(reading) })));
      if (current !== signature) { signature = current; return false; }
      return values;
    }, { ...options, description: '核验同一评价的举报受理或成功状态' });
    options.guard();
    const recovered = [];
    const changes = [];
    for (const { id, reading } of observations) {
      const entry = structuredClone(byId.get(id));
      const diagnostic = { ...reading, stage: 'reconcile', observedAt: new Date().toISOString() };
      let validText = false;
      try { Templates.validate('report', entry.reportText); validText = true; } catch { /* 未知文案不自动恢复。 */ }
      if (!['record_report_accepted', 'record_report_rejected'].includes(reading.evidence) || !validText ||
          entry.reason !== Config.reportReason || ![1, 2, 3].includes(entry.star)) {
        const recent = batch.reconciliationObservations ||= [];
        recent.push({ attemptId: id, ...diagnostic });
        if (recent.length > 50) recent.shift();
        continue;
      }
      // 只有业务状态改变才写回，且保留原提交诊断。
      changes.push(entry);
      entry.reconciliationDiagnostics = diagnostic;
      ReportAttempts.update(entry, reading.evidence === 'record_report_rejected' ? 'submitted_unverified' : 'confirmed', reading.evidence);
      entry.verification = { source: 'current_record_status', statusText: reading.status.text };
      recovered.push({ ...entry, attemptId: entry.id, content: entry.content ?? Config.reportContent, recovered: true });
    }
    await writeEntries(changes);
    for (const entry of rememberInconclusive ? uncertain : changes) observed.add(entry.id);
    return recovered;
  }

  const ReportAttempts = (() => {
    const pending = entry => ['submitting', 'submitted_unverified'].includes(entry.status);
    function create(rec, batch) {
      return { id: crypto.randomUUID(), key: rec.key, shop: rec.shop, order: rec.order,
        goodsId: rec.goodsId, time: rec.time, star: rec.star, day: batch.day, status: 'submitting',
        content: rec.content, strategy: batch.strategy, reportText: rec.reportText,
        reason: Config.reportReason, at: new Date().toISOString(), history: [] };
    }
    function update(entry, status, evidence) {
      entry.history = [...(entry.history || []), { status: entry.status, at: entry.at, evidence: entry.evidence }];
      Object.assign(entry, { status, evidence, at: new Date().toISOString() });
      if (evidence === 'record_report_rejected') entry.outcome = 'rejected';
    }
    return Object.freeze({ pending, create, update });
  })();

  const ReportLedger = (() => {
    const statuses = ['submitting', 'submitted_unverified', 'confirmed', 'not_submitted_user_verified'];
    const day = () => {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai',
        year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      const get = type => parts.find(part => part.type === type).value;
      return `${get('year')}-${get('month')}-${get('day')}`;
    };
    const { migrated } = IndexedJournal;
    let records;
    let byKey;
    let totals;
    let revision;
    let batchSnapshot;
    const { pending } = ReportAttempts;
    const invalid = () => new HelperError('INVALID_REPORT_JOURNAL', '举报台账格式异常，未开始提交。');
    const store = IndexedJournal.open(Config.reportDatabase, { keyPath: 'sequence', autoIncrement: true }, cause =>
      new HelperError('STORAGE_UNAVAILABLE', '举报防重台账无法访问，操作停止。', { cause }), 2);
    const migrationConflict = () => new HelperError('LEGACY_REPORT_CONFLICT',
      '已启用新举报台账后发现旧版举报记录，请核对旧版与当前版的记录。');

    function readLegacy() {
      const data = Ledger.read(localStorage, Config.reportJournalKey, undefined, 'INVALID_REPORT_JOURNAL');
      if (data === undefined) return null;
      if (data?.schema === 2 && data.storage === migrated) return migrated;
      if (data?.schema !== 1 || !Array.isArray(data.attempts) ||
          data.attempts.some(entry => !entry || !statuses.includes(entry.status) ||
            entry.history !== undefined && !Array.isArray(entry.history) ||
            typeof entry.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day) ||
            ![entry.order, entry.goodsId, entry.time].every(value => typeof value === 'string' && value.length) ||
            entry.key !== ReviewDOM.recordKey(entry)) ||
          new Set(data.attempts.map(entry => entry.id)).size !== data.attempts.length) throw invalid();
      return data;
    }
    function lightEntry(entry) {
      const { entryDiagnostics, submissionDiagnostics, reconciliationDiagnostics, ...result } = entry;
      if (entryDiagnostics) {
        const { last, ...operations } = entryDiagnostics;
        result.entryDiagnostics = operations;
      }
      if (submissionDiagnostics) {
        const { rowDOM, ...evidence } = submissionDiagnostics;
        result.submissionDiagnostics = evidence;
      }
      if (reconciliationDiagnostics) {
        const { rowDOM, ...evidence } = reconciliationDiagnostics;
        result.reconciliationDiagnostics = evidence;
      }
      return result;
    }
    function count(entry, change) {
      if (entry.status === 'confirmed') totals.confirmed += change;
      if (pending(entry) && entry.outcome !== 'rejected') totals.uncertain += change;
    }
    function cache(row) {
      const { entry } = row;
      const previous = records.get(entry.id);
      if (previous) count(previous.entry, -1);
      records.set(entry.id, row);
      let matches = byKey.get(entry.key);
      if (!matches) { matches = new Map(); byKey.set(entry.key, matches); }
      matches.set(entry.id, entry);
      count(entry, 1);
    }
    function load(rows, token) {
      records = new Map();
      byKey = new Map();
      totals = { confirmed: 0, uncertain: 0 };
      for (const row of rows) cache(row);
      revision = token;
    }
    async function prepare() {
      const token = await store.prepare(Config.reportJournalKey, readLegacy,
        data => data.attempts.map(entry => ({ entry: lightEntry(entry) })), invalid, migrationConflict);
      if (!records || token !== revision) {
        const [next, rows] = await store.view();
        load(rows, next);
      }
    }
    async function refreshView() {
      const before = revision;
      const [state, token] = await store.state();
      if (state !== 'active' && state !== 'fresh') {
        const legacy = readLegacy();
        if (legacy !== migrated) return legacy || { schema: 1, attempts: [] };
        if (state !== 'prepared') throw invalid();
      }
      if (records && token === revision) return journal();
      const [next, rows] = await store.view();
      if (before === revision && !Actions.status().busy) load(rows, next);
      return { schema: 1, attempts: rows.map(row => structuredClone(row.entry)) };
    }
    function journal() {
      if (records) return { schema: 1, attempts: [...records.values()].map(row => structuredClone(row.entry)) };
      const legacy = readLegacy();
      if (legacy === migrated) throw new HelperError('REPORT_JOURNAL_LOADING', '正在读取举报台账，请稍候。');
      return legacy || { schema: 1, attempts: [] };
    }
    function stats(data) {
      if (!data && totals) return { ...totals };
      const { attempts } = data || journal();
      return { confirmed: attempts.filter(entry => entry.status === 'confirmed').length,
        uncertain: attempts.filter(entry => pending(entry) && entry.outcome !== 'rejected').length };
    }
    function previous(rec) {
      const entries = [...(byKey.get(rec.key)?.values() || [])];
      return entries.find(pending) || entries.find(entry => entry.status === 'confirmed') || null;
    }
    async function reserve(rec, batch) {
      if ([...(byKey.get(rec.key)?.values() || [])].some(entry => entry.status !== 'not_submitted_user_verified')) {
        throw new HelperError('REPORT_ALREADY_SUBMITTED', '当前身份已有举报提交，未重复发送。');
      }
      const entry = ReportAttempts.create(rec, batch);
      entry.day = day();
      const written = await store.change(attempts => [attempts.add({ entry })]);
      cache({ sequence: written.results[0], entry });
      revision = written.revision;
      rec.attemptId = entry.id;
      rec.status = 'submitting';
    }
    async function release(rec) {
      const row = records.get(rec.attemptId);
      const written = await store.change(attempts => [attempts.delete(row.sequence)]);
      records.delete(row.entry.id);
      const matches = byKey.get(row.entry.key);
      matches.delete(row.entry.id);
      if (!matches.size) byKey.delete(row.entry.key);
      count(row.entry, -1);
      delete rec.attemptId;
      revision = written.revision;
    }
    function editable(id, code, message) {
      const row = records.get(id);
      if (!row || !pending(row.entry)) throw new HelperError(code, message);
      return structuredClone(row.entry);
    }
    async function writeEntries(entries) {
      if (!entries.length) return;
      const rows = entries.map(entry => ({ sequence: records.get(entry.id).sequence, entry: structuredClone(lightEntry(entry)) }));
      const written = await store.change(attempts => rows.map(row => attempts.put(row)));
      rows.forEach(cache);
      revision = written.revision;
    }
    async function update(rec, status, evidence = '') {
      const entry = editable(rec.attemptId, 'REPORT_JOURNAL_CHANGED', '举报提交台账变化，需人工核验。');
      ReportAttempts.update(entry, status, evidence);
      if (rec.submissionDiagnostics) entry.submissionDiagnostics = rec.submissionDiagnostics;
      if (rec.entryDiagnostics) entry.entryDiagnostics = rec.entryDiagnostics;
      await writeEntries([entry]);
      rec.status = status;
      rec.evidence = evidence;
    }
    function saveBatch(batch, record) {
      BatchSnapshot.update(batch, record);
      batchSnapshot = batch;
    }
    const persistBatch = batch => BatchSnapshot.persist(Config.reportBatchKey, batch);
    const lastBatch = () => batchSnapshot || Ledger.read(sessionStorage, Config.reportBatchKey, null);
    async function exportData() {
      const data = await refreshView();
      const unconditional = await ReportDiagnostics.read().catch(error => ({
        error: { code: error.code || error.name, message: error.message },
      }));
      const blob = new Blob([JSON.stringify({ mode: 'report', exportedAt: new Date().toISOString(),
        build: { version: Config.version, channel: Config.channel, branch: Config.branch, baseVersion: Config.baseVersion },
        runtime: Actions.status(), page: { url: location.href, readyState: document.readyState },
        startupDOM: ReviewDOM.startupState(Config.reportStars), stats: stats(data), batch: lastReportBatch(),
        journal: data, unconditional }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `pdd-evaluation-reports-${Date.now()}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    async function resolve(id, verdict, note) {
      if (Actions.status().busy) throw new HelperError('BUSY', '任务期间不能修改举报台账。');
      if (!['confirmed', 'not_submitted_user_verified'].includes(verdict) || !String(note || '').trim()) {
        throw new HelperError('INVALID_RESOLUTION', '人工核验必须明确结论并填写依据。');
      }
      if (!navigator.locks?.request) throw new HelperError('LOCK_UNAVAILABLE', '浏览器不支持运行锁。');
      return navigator.locks.request(Config.lockName, { ifAvailable: true }, async lock => {
        if (!lock) throw new HelperError('OTHER_TAB_BUSY', '其他标签页正在运行，无法人工核验。');
        await prepare();
        const entry = editable(id, 'NO_UNCERTAIN_ENTRY', '没有该提交对应的未知举报。');
        entry.history = [...(entry.history || []),
          { status: entry.status, at: entry.at, evidence: entry.evidence }];
        entry.status = verdict;
        entry.at = new Date().toISOString();
        entry.manualVerification = { note: String(note), at: entry.at };
        await writeEntries([entry]);
        return { ...entry };
      });
    }
    async function reconcile(batch, options, observed) {
      if (!totals.uncertain) return [];
      // 本次遍历的可见评价按身份查待核验记录，避免反复扫全量历史。
      const visibleKeys = new Set(ReviewDOM.pageRecords('').map(entry => entry.key));
      const uncertain = [...visibleKeys].flatMap(key => [...(byKey.get(key)?.values() || [])])
        .filter(entry => !observed.has(entry.id) && pending(entry) && entry.outcome !== 'rejected');
      return reconcileAttempts(batch, options, observed, uncertain, writeEntries);
    }
    return Object.freeze({ day, journal, stats, previous, prepare, refreshView, reserve, release, update,
      saveBatch, persistBatch, lastBatch, exportData, resolve, reconcile });
  })();

  const Execution = (() => {
    function attach(batch, options, report = false, recorder = ReportLedger) {
      const save = () => report ? recorder.saveBatch(batch) : Ledger.saveBatch(batch);
      batch.build = { channel: Config.channel, branch: Config.branch, baseVersion: Config.baseVersion };
      batch.timing = options.timing;
      batch.events = [];
      batch.recoveries = [];
      batch.queries = [];
      let lastQuery;
      options.onQuery = query => {
        const signature = JSON.stringify(query);
        if (signature === lastQuery) return;
        lastQuery = signature;
        const index = batch.queries.findIndex(value => value.startedAt === query.startedAt);
        if (index < 0) batch.queries.push(query);
        else batch.queries[index] = query;
        if (batch.queries.length > 12) batch.queries.shift();
        save();
      };
      options.onRecovery = event => {
        batch.recoveries.push(event);
        if (batch.recoveries.length > 60) batch.recoveries.shift();
        batch.lastRecovery = event;
        save();
      };
      function step(code, label, details = {}) {
        const at = new Date().toISOString();
        batch.progress = { code, label, startedAt: at, updatedAt: at, ...details };
        batch.events.push({ code, label, at });
        if (batch.events.length > 40) batch.events.shift();
        save();
        Actions.update({ message: `${label}；已用时0秒。` });
      }
      options.onWait = wait => {
        if (!batch.progress) return;
        batch.progress.updatedAt = new Date().toISOString();
        batch.progress.wait = wait;
        save();
        Actions.update({ message: `${batch.progress.label}：${wait.description}，已等待${Math.floor(wait.elapsedMs / 1000)}秒`
          + `（本步上限${Math.ceil(wait.maxTimeoutMs / 1000)}秒${wait.extended ? '，检测到进展，继续等待' : ''}）。` });
      };
      options.step = step;
      return Object.freeze({ step, save });
    }
    return Object.freeze({ attach });
  })();

  const ReportDiagnostics = (() => {
    const retentionMs = 72 * 60 * 60 * 1000;
    const store = IndexedJournal.open(Config.unconditionalReportDatabase, { keyPath: 'id' }, cause =>
      new HelperError('STORAGE_UNAVAILABLE', '无条件举报排错记录无法访问，操作停止。', { cause }), 1, true);
    let batchSnapshot;
    let maintainedAt;
    let maintaining;
    const unexpired = batch => batch && Date.parse(batch.startedAt) + retentionMs > Date.now();

    async function maintain() {
      const now = Date.now();
      if (maintainedAt !== undefined && now >= maintainedAt && now - maintainedAt < retentionMs) return;
      if (!maintaining) {
        maintaining = store.transact(['attempts', 'metadata'], 'readwrite', transaction => {
          const attempts = transaction.objectStore('attempts');
          const meta = transaction.objectStore('metadata');
          const last = meta.get('lastCleanupAt');
          last.onsuccess = () => {
            if (now >= last.result && now - last.result < retentionMs) return;
            const cursor = attempts.index('expiry').openKeyCursor(IDBKeyRange.upperBound(now));
            cursor.onsuccess = () => {
              const row = cursor.result;
              if (row) {
                attempts.delete(row.primaryKey);
                row.continue();
              } else meta.put(now, 'lastCleanupAt');
            };
          };
          return [last];
        }).then(([last]) => { maintainedAt = now >= last && now - last < retentionMs ? last : now; })
          .finally(() => { maintaining = undefined; });
      }
      await maintaining;
    }
    function saveBatch(batch, record) {
      BatchSnapshot.update(batch, record);
      batchSnapshot = batch;
    }
    function persistBatch(batch) {
      if (unexpired(batch)) BatchSnapshot.persist(Config.unconditionalBatchKey, batch);
    }
    function lastBatch() {
      if (unexpired(batchSnapshot)) return batchSnapshot;
      batchSnapshot = undefined;
      const saved = Ledger.read(sessionStorage, Config.unconditionalBatchKey, null);
      if (unexpired(saved)) return saved;
      if (saved) {
        try { sessionStorage.removeItem(Config.unconditionalBatchKey); } catch { /* 已从读取与导出过滤。 */ }
      }
      return null;
    }
    async function read() {
      await maintain();
      const [rows] = await store.transact(['attempts'], 'readonly', transaction => [transaction
        .objectStore('attempts').index('expiry').getAll(IDBKeyRange.lowerBound(Date.now(), true))]);
      return { retentionHours: 72, batch: lastBatch(), attempts: rows.map(row => row.entry) };
    }
    function forRun() {
      const rows = new Map();
      const keys = new Map();
      const pendingKeys = new Set();
      const write = (mode, operation) => store.transact(['attempts'], mode, transaction =>
        operation(transaction.objectStore('attempts')));
      async function reserve(rec, batch) {
        const entry = ReportAttempts.create(rec, batch);
        const row = { id: entry.id, expiresAt: Date.now() + retentionMs, entry };
        await write('readwrite', attempts => [attempts.add(row)]);
        rows.set(row.id, row);
        keys.set(entry.key, row.id);
        pendingKeys.add(entry.key);
        rec.attemptId = row.id;
        rec.status = 'submitting';
      }
      async function release(rec) {
        await write('readwrite', attempts => [attempts.delete(rec.attemptId)]);
        rows.delete(rec.attemptId);
        keys.delete(rec.key);
        pendingKeys.delete(rec.key);
        delete rec.attemptId;
      }
      async function writeEntries(entries) {
        if (!entries.length) return;
        const changed = entries.map(entry => ({ ...rows.get(entry.id), entry }));
        const retained = changed.filter(row => row.expiresAt > Date.now());
        if (retained.length) await write('readwrite', attempts => retained.map(row => attempts.put(row)));
        for (const row of changed) {
          rows.set(row.id, row);
          if (!ReportAttempts.pending(row.entry) || row.entry.outcome === 'rejected') pendingKeys.delete(row.entry.key);
        }
      }
      async function update(rec, status, evidence) {
        const entry = structuredClone(rows.get(rec.attemptId).entry);
        ReportAttempts.update(entry, status, evidence);
        if (rec.submissionDiagnostics) entry.submissionDiagnostics = rec.submissionDiagnostics;
        if (rec.entryDiagnostics) entry.entryDiagnostics = rec.entryDiagnostics;
        await writeEntries([entry]);
        rec.status = status;
        rec.evidence = evidence;
      }
      function reconcile(batch, options, observed) {
        if (!pendingKeys.size) return [];
        const visible = new Set(ReviewDOM.pageRecords('').map(rec => rec.key));
        const uncertain = [...visible].filter(key => pendingKeys.has(key))
          .map(key => rows.get(keys.get(key)).entry).filter(entry => !observed.has(entry.id));
        return reconcileAttempts(batch, options, observed, uncertain, writeEntries, false);
      }
      return { prepare: maintain, reserve, release, update, reconcile, saveBatch, persistBatch };
    }
    return Object.freeze({ maintain, forRun, lastBatch, read });
  })();

  function lastReportBatch() {
    const regular = ReportLedger.lastBatch();
    const unconditional = ReportDiagnostics.lastBatch();
    if (!regular || unconditional?.startedAt >= regular.startedAt) return unconditional;
    return regular;
  }

  const Reports = (() => {
    async function submit(rec, batch, options, recorder) {
      rec.reportText = batch.templates.reportText;
      options.guard();
      const entry = await ReportEntry.open(rec, batch, options);
      if (entry.data.processed) { rec.status = 'skipped_already_reported'; return; }
      options.guard();
      options.step?.('report_modal', `核验${rec.star}星订单${rec.order}的举报弹框`);
      try {
        await ReportDOM.waitModal(rec, rec.star, options, 'opened', modal => Boolean(ReportDOM.reason(modal, true)));
      } catch (error) {
        if (error.code === 'TIMEOUT') throw Object.assign(
          new HelperError('REPORT_REASON_UNAVAILABLE', '举报原因选项未能加载或不可用。'), { details: error.details });
        throw error;
      }
      ReportDOM.current(rec, rec.star);
      let modal = ReportDOM.modal(rec, rec.star);
      let choice = ReportDOM.reason(modal);
      if (!ReportDOM.reasonEnabled(choice)) {
        const verdict = await ReportDOM.reasonDisabledStable(modal, options);
        if (verdict?.state === 'unavailable') throw Object.assign(
          new HelperError('REPORT_REASON_DISABLED', '本条评价的同行恶意差评选项持续禁用。'), { details: verdict });
        if (verdict?.state !== 'recovered') {
          throw new HelperError('REPORT_REASON_UNAVAILABLE', '同行恶意差评选项不可用。');
        }
        modal = ReportDOM.modal(rec, rec.star);
        choice = ReportDOM.reason(modal);
        if (!ReportDOM.reasonEnabled(choice)) throw new HelperError('REPORT_REASON_UNAVAILABLE', '同行恶意差评选项不可用。');
      }
      options.guard();
      options.onReportReasonEnabled();
      if (!ReportDOM.reasonSelected(ReportDOM.modal(rec, rec.star))) choice.click();
      await ReportDOM.waitModal(rec, rec.star, options, 'reason_selected', modal => {
        return ReportDOM.reasonSelected(modal) &&
          ReviewDOM.one(Config.selectors.reportInput, '举报说明输入框', modal, true);
      });
      options.guard();
      const input = ReviewDOM.one(Config.selectors.reportInput, '举报说明输入框', ReportDOM.modal(rec, rec.star));
      if (input.value) throw new HelperError('EXISTING_REPORT_TEXT', '举报框已有说明，未覆盖或提交。');
      if (rec.reportText.length < 20 || rec.reportText.length > 500 ||
          input.maxLength > 0 && input.maxLength < rec.reportText.length) {
        throw new HelperError('REPORT_TOO_LONG', '统一举报文案不符合说明输入限制。');
      }
      ReviewDOM.setValue(input, rec.reportText);
      await ReportDOM.waitModal(rec, rec.star, options, 'text_filled', modal => {
        const button = ReviewDOM.one(Config.selectors.reportButton, '提交举报按钮', modal, true);
        return ReviewDOM.one(Config.selectors.reportInput, '举报说明', modal, true)?.value === rec.reportText &&
          ReportDOM.reasonSelected(modal) && button && DOM.enabled(button) &&
          button.getAttribute('data-tracking-click-params') === 'reason_type=8';
      });
      await Wait.until(() => !ReportDOM.successMessages().length,
        { ...options, description: '等待旧举报成功提示消失' });
      let armed = false;
      let freshSuccess = false;
      let lastReading;
      let signature;
      const observer = new MutationObserver(() => {
        if (armed && ReportDOM.successMessages().length) freshSuccess = true;
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      let submitted = false;
      let closeResponse;
      try {
        const checkButton = () => {
          options.guard();
          ReportDOM.current(rec, rec.star);
          const modal = ReportDOM.modal(rec, rec.star, 'before_submit');
          const button = ReviewDOM.one(Config.selectors.reportButton, '提交举报按钮', modal);
          if (!ReportDOM.reasonSelected(modal) ||
              ReviewDOM.one(Config.selectors.reportInput, '举报说明', modal).value !== rec.reportText ||
              !DOM.enabled(button) || button.getAttribute('data-tracking-click-params') !== 'reason_type=8') {
            throw new HelperError('REPORT_NOT_READY', '举报提交前表单状态改变。');
          }
          return button;
        };
        checkButton();
        await recorder.reserve(rec, batch);
        let button;
        try { button = checkButton(); }
        catch (error) {
          try {
            await recorder.release(rec);
            rec.status = 'pending';
          } catch (cause) {
            if (error.code !== 'REPORT_DAILY_LIMIT_REACHED') throw cause;
            error.cause = cause;
          }
          throw error;
        }
        recorder.saveBatch(batch);
        submitted = true;
        armed = true;
        rec.entryDiagnostics.submissionClicked = true;
        rec.entryDiagnostics.submissionClickedAt = new Date().toISOString();
        closeResponse = QueryResponse.watchReport(() => button.click(), options.reportLimit.response);
        const evidence = await Wait.until(() => {
          if (ReportDOM.successMessages().length) freshSuccess = true;
          lastReading = ReportDOM.submissionState(rec, freshSuccess && !batch.requireRecordEvidence);
          rec.submissionDiagnostics = { ...lastReading, observedAt: new Date().toISOString() };
          const current = JSON.stringify(ReportDOM.evidenceSignature(lastReading));
          if (current !== signature) { signature = current; return false; }
          return lastReading.evidence;
        }, { ...options, timeoutMs: Config.submissionTimeoutMs,
          description: '等待本次举报受理证据及弹框关闭' });
        options.guard();
        await recorder.update(rec, evidence === 'record_report_rejected' ? 'submitted_unverified' : 'confirmed', evidence);
        if (evidence === 'record_report_rejected') rec.status = 'skipped_report_rejected';
        recorder.saveBatch(batch);
        Actions.update({ message: `本次成功举报${batch.summary.reported}/${batch.target ?? '全部'}条；已检查${batch.summary.checked}条。` });
        await Results.stable(options);
      } catch (error) {
        if (submitted && !['confirmed', 'skipped_report_rejected'].includes(rec.status)) {
          batch.requireRecordEvidence = true;
          const limitReached = error.code === 'REPORT_DAILY_LIMIT_REACHED';
          rec.submissionDiagnostics = ReportDOM.diagnostics(rec,
            { ...(lastReading || ReportDOM.submissionState(rec, freshSuccess)),
              ...(limitReached ? { limit: error.details } : {}),
              waitError: { code: error.code || error.name, message: error.message } });
          try { await recorder.update(rec, 'submitted_unverified', error.code || error.message); }
          catch (cause) {
            if (!limitReached) throw cause;
            error.cause = cause;
          }
          recorder.saveBatch(batch);
          if (limitReached) throw error;
          throw Object.assign(new HelperError('REPORT_SUBMITTED_UNVERIFIED',
            '本条已发出一次举报但结果不明；未计成功，保留待核验且不重发。页面可操作时继续其他评价。'),
          { details: rec.submissionDiagnostics });
        }
        throw error;
      } finally {
        closeResponse?.();
        observer.disconnect();
      }
    }
    return Object.freeze({ submit });
  })();

  const ReportWorkflow = (() => {
    function historicalPage(batch) {
      const page = ReviewDOM.page();
      const groups = ReviewDOM.groups();
      const rows = ReviewDOM.pageRecords(batch.shop);
      const keys = rows.map(row => row.key);
      const complete = page.size !== null && page.total !== null &&
        groups.length === page.size && rows.length === groups.length &&
        new Set(keys).size === keys.length;
      const processed = complete && groups.every((group, index) => {
        if (ReportDOM.stars(group) !== batch.star || batch.params.goodsId && rows[index].goodsId !== batch.params.goodsId) return false;
        const entry = ReportEntry.inspect(group).data;
        return entry.processed && entry.rowCount === 1 && entry.headerCount <= 1 && entry.regionCount <= 1;
      });
      return { number: page.number, total: page.total, size: page.size, keys, processed };
    }
    function historyScan(batch) {
      const previousKeys = new Set();
      const pageKeys = new Set();
      let initial;
      let streak = 0;
      let last;
      let onlyHistory;
      function begin() {
        if (initial) return;
        initial = historicalPage(batch);
        onlyHistory = initial.processed;
        initial.unreadableRows = batch.unreadableRows;
        for (const key of initial.keys) pageKeys.add(key);
      }
      function visit(rec) {
        pageKeys.add(rec.key);
        onlyHistory &&= rec.status === 'skipped_already_reported' && initial.keys.includes(rec.key);
      }
      function finish() {
        const current = historicalPage(batch);
        const unchanged = current.processed && current.number === initial.number && current.total === initial.total &&
          batch.unreadableRows === initial.unreadableRows &&
          current.size === initial.size && current.keys.length === initial.keys.length &&
          current.keys.every((key, index) => key === initial.keys[index] && !previousKeys.has(key));
        const consecutive = last && current.number === last.number + 1 && current.total === last.total && current.size === last.size;
        streak = onlyHistory && unchanged ? (consecutive ? streak + 1 : 1) : 0;
        last = current;
        for (const key of current.keys) pageKeys.add(key);
        for (const key of pageKeys) previousKeys.add(key);
        pageKeys.clear();
        initial = undefined;
        return streak;
      }
      return { begin, visit, finish };
    }
    async function execute(p, job, templates) {
      const options = job.options;
      const strategy = p.strategy || 'template';
      const unconditional = strategy === 'unconditional';
      const recorder = unconditional ? ReportDiagnostics.forRun() : ReportLedger;
      const starLabels = Config.reportStars;
      const effectiveTarget = p.n ?? (unconditional ? Config.unconditionalReportTarget : null);
      const target = effectiveTarget ?? Infinity;
      const batch = { id: crypto.randomUUID(), version: Config.version, taskMode: 'report',
        startedAt: new Date().toISOString(), day: ReportLedger.day(), shop: '',
        params: p, templates, strategy, target: effectiveTarget, star: 1, phase: 'querying', records: [], reconciled: [] };
      recorder.saveBatch(batch);
      Actions.update({ tone: 'info', message: `已开始新批次：本次成功举报0/${batch.target ?? '全部'}条，检查0条，跳过0条。` });
      const originalGuard = options.guard;
      let filterSignature;
      const limit = ReportDOM.watchDailyLimit();
      options.reportLimit = limit;
      let blockedReason;
      options.onReportReasonEnabled = () => { blockedReason = undefined; };
      options.onReportReasonDisabled = (rec, error) => {
        options.guard();
        const current = { rank: rec.rank, star: rec.star, stableMs: error.details?.stableMs };
        if (blockedReason) throw Object.assign(new HelperError('REPORT_REASON_REPEATEDLY_DISABLED',
          '连续两条待举报评价的同行恶意差评选项持续不可用，已暂停本批次。'),
        { details: { records: [blockedReason, current], reason: Config.reportReason } });
        blockedReason = current;
      };
      options.guardContext = () => {
        originalGuard();
        const current = filterSignature && ReviewDOM.filterSignature(true);
        if (current && current !== filterSignature) {
          throw new HelperError('FILTER_CHANGED', '举报期间查询条件改变，已停止。');
        }
      };
      options.guard = () => { options.guardContext(); limit.check(); };
      try {
        const execution = Execution.attach(batch, options, true, recorder);
        let pagePrepared = false;
        await recorder.prepare();
        options.guard();
        const observedHistory = new Set();
        const currentAttempts = new Map();
        const refreshHistory = async () => {
          const recovered = await recorder.reconcile(batch, options, observedHistory);
          for (const entry of recovered) {
            const current = currentAttempts.get(entry.id);
            if (current && ['submitting', 'submitted_unverified'].includes(current.status)) {
              current.status = entry.outcome === 'rejected' ? 'skipped_report_rejected' : 'confirmed';
              current.evidence = entry.evidence;
              current.confirmedLater = true;
              recorder.saveBatch(batch, current);
            } else batch.reconciled.push({ id: entry.id, day: entry.day, key: entry.key });
          }
          recorder.saveBatch(batch); // 旧历史不计目标；本次尝试稍后确认仍计入本次。
        };
        let turns = 0;
        const turn = async direction => {
          if (++turns > Config.maxPages) throw new HelperError('PAGE_LIMIT', '举报翻页超过保护上限。');
          return Results.turn(direction, options);
        };
        const preparePage = async () => {
          if (pagePrepared) return;
          execution.step('prepare', '等待评价筛选和查询控件');
          await Wait.until(() => ReviewDOM.startupReady(ReviewDOM.startupState([starLabels[0]])),
          { ...options, timeoutMs: Config.resultTimeoutMs, description: '等待评价举报查询控件',
            progress: () => ReviewDOM.startupState([starLabels[0]]) });
          batch.shop = ReviewDOM.shopLabel();
          if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '页面已有弹框，举报前停止。');
          const residuals = ReviewDOM.all('input, textarea', ReviewDOM.form()).filter(element =>
            DOM.visible(element) && element !== ReviewDOM.goods() && !element.readOnly &&
            !['checkbox', 'radio', 'button', 'submit', 'hidden'].includes(element.type) && element.value.trim());
          if (residuals.length) throw new HelperError('RESIDUAL_FILTER', '存在未指定的订单号或关键词，请清空后再举报。');
          pagePrepared = true;
        };
        const queryStar = async label => {
          await preparePage();
          options.guard();
          filterSignature = undefined;
          execution.step('goods', '设置并核验商品ID');
          await Wait.until(() => ReviewDOM.startupState().goodsEnabled,
            { ...options, stableMs: 0, description: '等待商品ID输入框可编辑', progress: () => ReviewDOM.startupState() });
          if (ReviewDOM.goods().value !== p.goodsId) ReviewDOM.setValue(ReviewDOM.goods(), p.goodsId);
          await Wait.until(() => ReviewDOM.goods().value === p.goodsId, { ...options, description: '核验举报商品ID' });
          batch.star = Number(label[0]);
          batch.phase = 'querying';
          recorder.saveBatch(batch);
          execution.step('select_star', `选择并核验${label}`);
          await ReportDOM.selectStar(label, options);
          filterSignature = ReviewDOM.filterSignature();
          batch.filters = JSON.parse(filterSignature);
          batch.selectedStar = batch.star;
          execution.step('query_ready', `${label}已选中，准备查询`);
          Actions.update({ message: `正在查询${label}；本次目标成功举报${batch.target ?? '全部'}条。` });
          const clickQuery = () => {
            const button = ReviewDOM.queryButton();
            if (!DOM.enabled(button)) throw new HelperError('QUERY_DISABLED', '查询按钮不可用。');
            button.click();
            batch.queryClickedAt = new Date().toISOString();
            execution.step('query_wait', `已点击${label}查询，等待结果`);
          };
          await Results.query(clickQuery, options, true);
          batch.phase = 'reporting';
          recorder.saveBatch(batch);
          execution.step('reporting', `${label}查询完成，检查评价`);
          await refreshHistory();
        };
        await preparePage();
        const seen = new Set();
        batch.starResults = [];
        for (const label of starLabels) {
          if (batch.summary.reported >= target) break;
          options.guard();
          const checkedBefore = batch.summary.checked;
          const reportedBefore = batch.summary.reported;
          await queryStar(label);
          await Results.stable(options);
          if (ReviewDOM.page().number !== 1) throw new HelperError('QUERY_PAGE_MISMATCH', '查询未返回第一页，已停止。');
          const history = unconditional ? historyScan(batch) : null;
          let historicalStopPage;
          while (batch.summary.reported < target) {
            options.guard();
            await Results.stable(options);
            await refreshHistory();
            if (batch.summary.reported >= target) break;
            history?.begin();
            const current = Results.nextRecord(seen, batch);
            if (!current) {
              const page = ReviewDOM.page();
              if (!ReviewDOM.canTurn(page.next)) break;
              if (history?.finish() >= Config.historicalReportPages) {
                historicalStopPage = page.number;
                break;
              }
              if (!ReviewDOM.groups().length) throw new HelperError('INCONSISTENT_EMPTY_PAGE', '举报空页仍可翻页。');
              await turn('next');
              continue;
            }
            const group = ReviewDOM.find(current);
            if (!group || ReportDOM.stars(group) !== batch.star) {
              throw new HelperError('REPORT_STAR_MISMATCH', '查询结果星级与当前处理星级不一致。');
            }
            if (p.goodsId && current.goodsId !== p.goodsId) {
              throw new HelperError('GOODS_FILTER_MISMATCH', '举报查询包含其他商品。');
            }
            const rec = { ...current, strategy, star: batch.star, rank: batch.records.length + 1, status: 'pending' };
            seen.add(rec.key);
            batch.records.push(rec);
            recorder.saveBatch(batch);
            Actions.update({ message: `${label}：正在检查第${rec.rank}条；成功举报${batch.summary.reported}/${batch.target ?? '全部'}条。` });
            const prior = unconditional ? null : ReportLedger.previous(rec);
            if (prior?.outcome === 'rejected') rec.status = 'skipped_report_rejected';
            else if (prior && ['submitting', 'submitted_unverified'].includes(prior.status)) {
              rec.status = 'skipped_pending_history';
              rec.historyAttemptId = prior.id;
            } else if (prior?.status === 'confirmed') rec.status = 'skipped_previously_reported';
            else if (!ReportDOM.eligible(rec, strategy)) rec.status = 'skipped_non_template';
            else {
              try { await Recovery.record(rec, options, true, current => Reports.submit(rec, batch, current, recorder)); }
              catch (error) {
                if (error.code !== 'REPORT_SUBMITTED_UNVERIFIED') throw error;
                options.guard();
                // 已发出但不明只隔离此条；弹框已关闭且列表可操作时继续本次目标。
                // 有弹框时不能把后续点击送入未知对话框，保留原错误与诊断。
                if (ReviewDOM.modals().length) {
                  error.message = '本条举报结果待核验，弹框仍未关闭；当前批次暂停，请检查弹框后重新运行。';
                  throw error;
                }
                rec.error = { code: error.code, message: error.message };
                await Results.stable(options);
                Actions.update({ tone: 'info', message: '本条结果待核验，本批不会重复发送；继续处理下一条。' });
              }
            }
            history?.visit(rec);
            if (rec.attemptId) currentAttempts.set(rec.attemptId, rec);
            recorder.saveBatch(batch);
            Actions.update({ message: `${label}：成功举报${batch.summary.reported}/${batch.target ?? '全部'}条；检查${batch.summary.checked}条，跳过${batch.summary.skipped}条。` });
          }
          batch.starResults.push({ star: Number(label[0]), checked: batch.summary.checked - checkedBefore,
            reported: batch.summary.reported - reportedBefore,
            state: batch.summary.reported >= target ? 'target_reached' : historicalStopPage ? 'historical_pages' : 'exhausted',
            ...(historicalStopPage ? { stoppedOnPage: historicalStopPage } : {}) });
          recorder.saveBatch(batch);
          if (batch.summary.reported < target) {
            const completion = historicalStopPage ? '连续3页均已处理，提前结束' : '已到末页';
            execution.step('star_completed', `${label}${completion}，${label === starLabels.at(-1) ? '汇总本次结果' : '继续下一星级'}`);
          }
        }
        options.guard();
        const earlyStars = batch.starResults.filter(result => result.state === 'historical_pages').map(result => `${result.star}星`);
        batch.stopReason = batch.summary.reported >= target ? 'target_reached' : earlyStars.length ? 'historical_pages' : 'stars_exhausted';
        batch.phase = 'completed';
        batch.progress = { code: 'completed', label: '本批次已完成', updatedAt: new Date().toISOString() };
        batch.completedAt = new Date().toISOString();
        recorder.saveBatch(batch);
        const descriptions = { target_reached: '已达到本次成功举报目标',
          historical_pages: '已结束所选星级扫描',
          stars_exhausted: '当前状态全部完成：1星、2星、3星结果已全部处理，暂无需要处理的评价' };
        const preparationFailed = BatchSnapshot.count(batch, 'skipped_pre_submit_failure');
        const entryFailed = BatchSnapshot.count(batch, 'skipped_report_entry_failure');
        if (batch.stopReason === 'stars_exhausted' && (preparationFailed || entryFailed || batch.unreadableRows || batch.summary.pending || batch.summary.skippedPending)) {
          descriptions.stars_exhausted = '已遍历所选星级结果；未完成项已单独记录';
        }
        Actions.update({ tone: 'success', message: `举报结束：本次成功${batch.summary.reported}条，检查${batch.summary.checked}条，跳过${batch.summary.skipped}条。${descriptions[batch.stopReason]}。`
          + (earlyStars.length ? `${earlyStars.join('、')}连续3页均已处理，提前结束；后续页未检查。` : '')
          + (batch.summary.pending ? `本次${batch.summary.pending}条结果待核验，未计成功，本批未重复发送。` : '')
          + (preparationFailed ? `其中${preparationFailed}条提交前准备失败，未发送，可再次运行处理。` : '')
          + (entryFailed ? `其中${entryFailed}条举报入口不可用，未发送，可再次运行处理。` : '')
          + (batch.summary.skippedPending ? `其中${batch.summary.skippedPending}条为历史待核验，已跳过且未重复举报。` : '')
          + (batch.unreadableRows ? `另有${batch.unreadableRows}条身份或正文不可核验，未操作。` : '') });
        return { ok: true, ...batch.summary, stats: unconditional ? { confirmed: batch.summary.reported, uncertain: batch.summary.pending } : ReportLedger.stats(), batch };
      } catch (error) {
        batch.phase = 'stopped';
        batch.interruptedStep = batch.progress;
        if (error.code === 'REPORT_DAILY_LIMIT_REACHED') {
          // 平台上限：保留星级、订单与本次计数，整批结束且不再查询后续星级。
          batch.stopReason = 'daily_report_limit';
          error.message = `今日举报次数已达平台上限，已停止运行。本次成功${batch.summary.reported}条，`
            + `检查${batch.summary.checked}条，跳过${batch.summary.skipped}条；未继续后续评价及星级，请明日再试。`;
        } else if (error.code === 'REPORT_REASON_REPEATEDLY_DISABLED') {
          batch.stopReason = 'report_reason_repeatedly_disabled';
          error.message = `连续两条待举报评价的同行恶意差评选项持续不可用，已暂停。本次成功${batch.summary.reported}条，`
            + `检查${batch.summary.checked}条，跳过${batch.summary.skipped}条。请核对平台是否限制了当前举报类型。`;
        }
        batch.progress = { code: 'stopped', label: '本批次已停止', updatedAt: new Date().toISOString() };
        batch.error = { code: error.code || error.name, message: error.message };
        if (error.details) batch.error.details = error.details;
        if (error.cause?.name) batch.error.storageCause = error.cause.name;
        recorder.saveBatch(batch);
        throw error;
      } finally {
        limit.close();
        recorder.persistBatch(batch);
      }
    }
    return Object.freeze({ execute });
  })();

  const Workflow = (() => {
    let navigating = false;
    let navigationTimer;
    let navigationExpired = false;
    function params(value = {}) {
      const rawN = value.n;
      const absentN = rawN === undefined || rawN === null || rawN === '';
      const n = absentN ? null : Number(rawN);
      if (!absentN && (!/^[1-9]\d*$/.test(String(rawN)) || !Number.isSafeInteger(n))) {
        throw new HelperError('INVALID_N', 'N必须是正整数，留空表示全部查询结果。');
      }
      const goodsId = value.goodsId === undefined || value.goodsId === null ? '' : String(value.goodsId).trim();
      if (goodsId && !/^\d+$/.test(goodsId)) throw new HelperError('INVALID_GOODS_ID', '商品ID必须是完整数字，或留空。');
      return { n, goodsId };
    }
    function reportParams(value = {}) {
      const strategy = value?.strategy;
      if (strategy !== undefined && !['template', 'unconditional', 'one-star-all'].includes(strategy)) {
        throw new HelperError('INVALID_REPORT_STRATEGY', '未知举报处理方式。');
      }
      const unconditional = ['unconditional', 'one-star-all'].includes(strategy);
      let p;
      try { p = params(value); } catch (error) {
        if (error.code === 'INVALID_N') throw new HelperError('INVALID_REPORT_N', unconditional
          ? '举报数量必须为正整数，无条件举报留空时目标为30条。'
          : '举报数量必须为正整数，留空处理全部符合条件的结果。');
        throw error;
      }
      if (unconditional) p.strategy = 'unconditional';
      return p;
    }
    async function execute(p, job, templates) {
      const options = job.options;
      let shop = '';
      const initialGuard = options.guard;
      let filterSignature;
      options.guard = () => {
        initialGuard();
        const current = filterSignature && ReviewDOM.filterSignature(true);
        if (current && current !== filterSignature) {
          throw new HelperError('FILTER_CHANGED', '批次期间查询条件改变，已停止。');
        }
      };
      const batch = { id: crypto.randomUUID(), version: Config.version, startedAt: new Date().toISOString(),
        shop, params: p, templates, phase: 'querying', records: [] };
      Ledger.saveBatch(batch);
      try {
        const execution = Execution.attach(batch, options);
        await Ledger.prepare();
        options.guard();
        execution.step('prepare', '等待评价筛选和查询控件');
        await Wait.until(() => ReviewDOM.startupReady(ReviewDOM.startupState(Config.targets)),
          { ...options, timeoutMs: Config.resultTimeoutMs, description: '等待评价查询控件',
            progress: () => ReviewDOM.startupState(Config.targets) });
        shop = ReviewDOM.shopLabel();
        batch.shop = shop;
        execution.step('select_star', '选择并核验4星、5星、未回复');
        // 从举报模式回到回复模式时，清除低星筛选，回复仍只选择4星、5星、未回复。
        for (const label of [...Config.reportStars, '已回复']) {
          const element = DOM.resolve(label);
          if (element && DOM.selected(element)) await ReportDOM.toggle(label, false, options);
        }
        await Actions.selectForBatch(job);
        options.guard();
        execution.step('goods', '设置并核验商品ID');
        await Wait.until(() => ReviewDOM.startupState().goodsEnabled,
          { ...options, stableMs: 0, description: '等待商品ID输入框可编辑', progress: () => ReviewDOM.startupState() });
        // 未指定也写入空值，清除页面残留ID；绝不静默继承旧查询条件。
        if (ReviewDOM.goods().value !== p.goodsId) ReviewDOM.setValue(ReviewDOM.goods(), p.goodsId);
        await Wait.until(() => ReviewDOM.goods().value === p.goodsId,
          { ...options, description: '核验商品ID输入条件' });
        const residuals = ReviewDOM.all('input, textarea', ReviewDOM.form()).filter(element =>
          DOM.visible(element) && element !== ReviewDOM.goods() && !element.readOnly &&
          !['checkbox', 'radio', 'button', 'submit', 'hidden'].includes(element.type) && element.value.trim());
        if (residuals.length) throw new HelperError('RESIDUAL_FILTER', '存在未指定的订单号/关键词等输入，请清空后再启动。');
        if (ReviewDOM.modals().length) throw new HelperError('EXISTING_MODAL', '页面已有弹框，查询前停止。');
        filterSignature = ReviewDOM.filterSignature();
        batch.filters = JSON.parse(filterSignature);
        execution.step('query_ready', '回复筛选已核验，准备查询');
        Actions.update({ message: `查询商品${p.goodsId || '全部'}；检查${p.n ?? '全部'}条。` });
        await Results.query(() => {
          const button = ReviewDOM.queryButton();
          if (!DOM.enabled(button)) throw new HelperError('QUERY_DISABLED', '查询按钮不可点击。');
          button.click();
          batch.queryClickedAt = new Date().toISOString();
          execution.step('query_wait', '已点击查询，等待评价结果');
        }, options);
        await Results.first(options);
        batch.initialTotal = ReviewDOM.page().total;
        batch.mode = 'sequential';
        batch.phase = 'replying';
        Ledger.saveBatch(batch);
        execution.step('replying', '查询完成，逐条检查评价');
        const seen = new Set();
        let turns = 0;
        const turn = async direction => {
          if (++turns > Config.maxPages) throw new HelperError('PAGE_LIMIT', '翻页次数超过保护上限，批次停止。');
          return Results.turn(direction, options);
        };
        while (batch.records.length < (p.n ?? Infinity)) {
          options.guard();
          await Results.stable(options);
          const current = Results.nextRecord(seen, batch);
          if (!current) {
            const page = ReviewDOM.page();
            if (!ReviewDOM.canTurn(page.next)) break;
            if (!ReviewDOM.groups().length) throw new HelperError('INCONSISTENT_EMPTY_PAGE', '空页仍可翻页，分页结构需核查。');
            await turn('next');
            continue;
          }
          if (p.goodsId && current.goodsId !== p.goodsId) {
            throw new HelperError('GOODS_FILTER_MISMATCH', '查询结果包含其他商品，已停止。');
          }
          const rec = { ...current, rank: batch.records.length + 1,
            checkedPage: ReviewDOM.page().number, status: 'pending' };
          seen.add(rec.key);
          batch.records.push(rec);
          Ledger.saveBatch(batch);
          Actions.update({ message: `正在检查第${rec.rank}${p.n ? `/${p.n}` : ''}条，订单${rec.order}；已确认回复${batch.summary.replied}条。` });
          const prior = Ledger.previous(rec);
          if (prior && ['submitting', 'submitted_unverified', 'quarantined'].includes(prior.status)) {
            rec.status = 'skipped_pending_history';
            rec.historyKey = prior.key;
          } else if (prior?.status === 'confirmed') {
            rec.status = 'skipped_previously_confirmed';
          } else if (!ReviewDOM.eligible(rec.content)) {
            rec.status = 'skipped_non_template';
          } else {
            try { await Recovery.record(rec, options, false, current => Replies.submit(rec, batch, current)); }
            catch (error) {
              if (error.code !== 'SUBMITTED_UNVERIFIED') throw error;
              options.guard();
              if (ReviewDOM.modals().length) {
                error.message = '本条回复结果待核验，弹框仍未关闭；请检查弹框后重新运行。';
                throw error;
              }
              rec.error = { code: error.code, message: error.message };
              await Results.stable(options);
              Actions.update({ tone: 'info', message: '本条回复待核验，已保留台账且不重发；继续检查其他评价。' });
            }
          }
          Ledger.saveBatch(batch);
          Actions.update({ message: `已检查${batch.summary.checked}${p.n ? `/${p.n}` : ''}条；确认回复${batch.summary.replied}条；跳过${batch.summary.skipped}条。` });
          // 未回复列表收缩会把后页记录移到前页；重新扫描可避免漏查，seen排除已检查身份。
          // 不寻找刚才的记录；达到N立即结束，不为回复数量继续补查。
          if (rec.status === 'confirmed' && batch.records.length < (p.n ?? Infinity)) {
            while (ReviewDOM.page().number > 1) {
              if (!await turn('prev')) throw new HelperError('CANNOT_RETURN_FIRST', '回复后不能返回第一页，已停止。');
            }
          }
        }
        batch.phase = 'completed';
        batch.progress = { code: 'completed', label: '本批次已完成', updatedAt: new Date().toISOString() };
        batch.completedAt = new Date().toISOString();
        batch.stopReason = p.n && batch.records.length >= p.n ? 'check_limit_reached' : 'results_exhausted';
        Ledger.saveBatch(batch);
        const pending = BatchSnapshot.count(batch, 'submitted_unverified');
        const skippedPending = BatchSnapshot.count(batch, 'skipped_pending_history');
        const preparationFailed = BatchSnapshot.count(batch, 'skipped_pre_submit_failure');
        const entryFailed = BatchSnapshot.count(batch, 'skipped_reply_entry_failure');
        const completion = batch.stopReason === 'results_exhausted'
          ? pending || skippedPending || preparationFailed || entryFailed || batch.unreadableRows
            ? '已遍历当前查询结果；未完成项已单独记录。'
            : '当前状态全部完成，暂无需要回复的评价。'
          : `已达到检查上限N=${p.n}。`;
        Actions.update({ tone: 'success',
          message: `批次完成：检查${batch.summary.checked}条，确认回复${batch.summary.replied}条，跳过${batch.summary.skipped}条。${completion}`
            + (pending ? `本次${pending}条回复待核验，未计成功且未重复发送。` : '')
            + (preparationFailed ? `其中${preparationFailed}条提交前准备失败，未发送，可再次运行处理。` : '')
            + (entryFailed ? `其中${entryFailed}条回复入口不可用，未发送，可再次运行处理。` : '')
            + (skippedPending ? `已跳过${skippedPending}条历史待核验记录。` : '')
            + (batch.unreadableRows ? `另有${batch.unreadableRows}条身份或正文不可核验，未操作。` : '') });
        return { ok: true, ...batch.summary, pending, skippedPending, batch };
      } catch (error) {
        batch.phase = 'stopped';
        batch.interruptedStep = batch.progress;
        batch.progress = { code: 'stopped', label: '本批次已停止', updatedAt: new Date().toISOString() };
        batch.error = { code: error.code || error.name, message: error.message };
        if (error.details) batch.error.details = error.details;
        Ledger.saveBatch(batch);
        throw error;
      } finally { BatchSnapshot.persist(Config.batchKey, batch); }
    }
    function navigate(p, taskMode = 'reply', templates) {
      if (navigating || Actions.status().busy) throw new HelperError('BUSY', '已有操作正在执行。');
      Ledger.write(sessionStorage, Config.pendingKey, { schema: 5,
        action: taskMode === 'report' ? 'report-batch' : 'start-batch',
        sourceUrl: location.href, params: p, templates, at: Date.now() });
      navigating = true;
      navigationExpired = false;
      Actions.update({ busy: true, taskMode, tone: 'info', message: '正在进入评价页，随后自动执行…' });
      const recover = message => {
        Ledger.remove(sessionStorage, Config.pendingKey);
        clearTimeout(navigationTimer);
        navigating = false;
        Actions.update({ busy: false, taskMode, tone: 'error', message });
      };
      navigationTimer = setTimeout(() => {
        if (!navigating) return;
        navigationExpired = true;
        try { recover('未完成评价页跳转，待执行任务已取消。请检查离页提示或网络后重新运行。'); }
        catch (error) { Actions.update({ taskMode, tone: 'error', message: error.message }); }
      }, Config.resultTimeoutMs);
      try {
        location.assign(Config.evaluationUrl);
      } catch (error) {
        navigationExpired = true;
        recover('评价页跳转失败，待执行任务已取消，请重新执行。');
        throw error;
      }
      return { navigating: true };
    }
    async function oneClickRun(value) {
      return start(value);
    }
    function cancel() {
      // 先同步中断本页等待，再清除跳转交接；即使存储失败也不继续当前批次。
      const taskMode = Actions.status().busy ? Actions.status().taskMode : Panel.taskMode();
      const stopped = Actions.cancel();
      const hadPending = Ledger.remove(sessionStorage, Config.pendingKey);
      if (navigating && navigationExpired) {
        clearTimeout(navigationTimer);
        navigating = false;
        Actions.update({ busy: false, taskMode, tone: 'info', message: '已清除超时的跳转任务，可以重新运行。' });
      } else if (navigating || hadPending) {
        // 浏览器导航可能已经发出；保留导航锁直到离开/返回，防止再次启动。
        Actions.update({ taskMode, tone: 'info',
          message: '已急停：待执行任务已清除，评价页加载后不会继续。已提交的操作无法撤销。' });
      } else if (stopped) {
        Actions.update({ taskMode, tone: 'info', message: '已请求急停，正在结束当前操作；已提交的操作无法撤销。' });
      } else {
        Actions.update({ taskMode, tone: 'info', message: '当前没有正在执行的任务。' });
      }
      return stopped || navigating || hadPending;
    }
    // 已在评价路径直接操作，保留URL参数及页面日期；其他后台页面同标签页跳转。
    async function start(value, taskMode = 'reply', savedTemplates) {
      const p = taskMode === 'report' ? reportParams(value) : params(value);
      if (navigating || Actions.status().busy) throw new HelperError('BUSY', '已有操作正在执行。');
      const templates = Templates.forRun(taskMode, savedTemplates);
      Panel.setTaskMode(taskMode);
      if (!/^\/goods\/evaluation\/index\/?$/.test(location.pathname)) return navigate(p, taskMode, templates);
      return Actions.runTask(async job => {
        if (!navigator.locks?.request) throw new HelperError('LOCK_UNAVAILABLE', '当前浏览器不支持批次互斥锁，未开始提交。');
        return navigator.locks.request(Config.lockName, { ifAvailable: true }, async lock => {
          if (!lock) throw new HelperError('OTHER_TAB_BUSY', '另一个后台标签页正在执行批次，请等待完成。');
          return taskMode === 'report' ? ReportWorkflow.execute(p, job, templates) : execute(p, job, templates);
        });
      }, taskMode);
    }
    function validPending(pending) {
      // 接受前两版完整导航参数；旧店铺约束不再参与执行。
      if (![1, 2, 3, 4, 5].includes(pending.schema) || !pending.params || Array.isArray(pending.params)) return false;
      const p = pending.params;
      if (!(p.n === null || Number.isSafeInteger(p.n) && p.n > 0) ||
          typeof p.goodsId !== 'string' || !/^\d*$/.test(p.goodsId)) return false;
      if (pending.schema === 4 && pending.action !== 'report-batch') return false;
      if (pending.schema < 4 && pending.action !== 'start-batch') return false;
      if (pending.schema === 5 && (!['report-batch', 'start-batch'].includes(pending.action) ||
          !pending.templates || typeof pending.templates !== 'object')) return false;
      if (p.strategy !== undefined && (pending.action !== 'report-batch' ||
          !['template', 'unconditional', 'one-star-all'].includes(p.strategy))) return false;
      if (pending.schema === 1) return true;
      if (typeof pending.sourceUrl !== 'string') return false;
      try {
        return new URL(pending.sourceUrl).origin === location.origin;
      } catch {
        return false;
      }
    }
    async function continueNavigation() {
      let taskMode = Panel.taskMode();
      try {
        const pending = Ledger.read(sessionStorage, Config.pendingKey, null);
        if (!pending) return;
        taskMode = pending.action === 'report-batch' ? 'report' : taskMode;
        Ledger.remove(sessionStorage, Config.pendingKey); // 验证消费成功，刷新不会重新自动提交。
        if (!validPending(pending) || !Number.isFinite(pending.at) ||
            Date.now() - pending.at < 0 || Date.now() - pending.at > 120000 ||
            !/^\/goods\/evaluation\/index\/?$/.test(location.pathname)) {
          throw new HelperError('EXPIRED_START', '跳转任务已过期或页面不符，请手动重新启动。');
        }
        taskMode = pending.action === 'report-batch' ? 'report' : 'reply';
        Panel.setParams(pending.params, taskMode);
        await start(pending.params, taskMode, pending.schema === 5 ? pending.templates : undefined);
      } catch (error) {
        Actions.update({ taskMode, tone: 'error', message: error.message });
      }
    }
    function restoreNavigation() {
      if (!navigating) return;
      clearTimeout(navigationTimer);
      navigating = false;
      navigationExpired = false;
      Actions.update({ busy: false, tone: 'info', message: '已返回页面，点击“一键运行”可重新启动。' });
    }
    return Object.freeze({ start, oneClickRun, startReport: value => start(value, 'report'),
      startUnconditionalReport: value => start({ ...value, strategy: 'unconditional' }, 'report'),
      startOneStarReport: value => start({ ...value, strategy: 'unconditional' }, 'report'),
      cancel, continueNavigation, restoreNavigation });
  })();

  const Panel = (() => {
    let host;
    let shadow;
    let lastRender = '';
    let checkedAt = '';
    let reportCheckedAt = '';
    const modeStatus = { reply: { tone: 'info', message: '设置参数后点击“一键运行”。' },
      report: { tone: 'info', message: '设置成功举报数量后点击“一键运行”。' } };
    let drag;
    let layout = readLayout();
    function readLayout() {
      try {
        const value = JSON.parse(localStorage.getItem(Config.panelKey) || 'null');
        if (value?.schema === 1 && ['expanded', 'collapsed', 'minimized'].includes(value.mode) &&
            (value.x === null && value.y === null || Number.isFinite(value.x) && Number.isFinite(value.y))) {
          return { schema: 1, mode: value.mode, x: value.x, y: value.y,
            taskMode: value.taskMode === 'report' ? 'report' : 'reply' };
        }
      } catch { /* 面板偏好失效不影响业务台账。 */ }
      return { schema: 1, mode: 'expanded', x: null, y: null, taskMode: 'reply' };
    }
    function saveLayout() {
      try { localStorage.setItem(Config.panelKey, JSON.stringify(layout)); } catch { /* 使用内存中的布局。 */ }
    }
    function place() {
      if (!host?.isConnected) return;
      const rect = host.getBoundingClientRect();
      const maxX = Math.max(8, innerWidth - rect.width - 8);
      const maxY = Math.max(8, innerHeight - rect.height - 8);
      const x = Math.min(maxX, Math.max(8, layout.x ?? innerWidth - rect.width - 20));
      const y = Math.min(maxY, Math.max(8, layout.y ?? innerHeight - rect.height - 24));
      host.style.left = `${x}px`;
      host.style.top = `${y}px`;
      host.style.right = 'auto';
      host.style.bottom = 'auto';
      if (layout.x !== null) { layout.x = x; layout.y = y; }
    }
    function applyLayout() {
      const section = shadow.querySelector('section');
      section.dataset.mode = layout.mode;
      shadow.querySelector('#body').hidden = layout.mode !== 'expanded' || layout.taskMode !== 'reply';
      shadow.querySelector('#report-body').hidden = layout.mode !== 'expanded' || layout.taskMode !== 'report';
      shadow.querySelector('#mode-switch').hidden = layout.mode !== 'expanded';
      shadow.querySelector('#drag-handle').hidden = layout.mode === 'minimized';
      shadow.querySelector('#minibar').hidden = layout.mode !== 'minimized';
      shadow.querySelector('#compact').hidden = layout.mode === 'expanded';
      const toggle = shadow.querySelector('#collapse');
      toggle.textContent = layout.mode === 'collapsed' ? '展开' : '收起';
      toggle.setAttribute('aria-expanded', String(layout.mode === 'expanded'));
      shadow.querySelector('#mode-reply').setAttribute('aria-pressed', String(layout.taskMode === 'reply'));
      shadow.querySelector('#mode-report').setAttribute('aria-pressed', String(layout.taskMode === 'report'));
      shadow.querySelector('#panel-title').textContent = layout.taskMode === 'report' ? 'PDD 自动举报差评' : 'PDD 自动筛选回复';
      shadow.querySelector('#minibar strong').textContent = layout.taskMode === 'report' ? 'PDD 举报差评' : 'PDD 评价助手';
      place();
    }
    function setMode(mode) {
      layout.mode = mode;
      applyLayout();
      saveLayout();
    }
    function setTaskMode(mode) {
      if (!['reply', 'report'].includes(mode)) throw new HelperError('INVALID_MODE', '未知执行模式。');
      if (Actions.status().busy && layout.taskMode !== mode) {
        throw new HelperError('BUSY', '运行中不能切换模式，请先急停或等待完成。');
      }
      layout.taskMode = mode;
      if (shadow) {
        applyLayout();
        lastRender = '';
        render();
      }
      saveLayout();
    }
    function beginDrag(event) {
      if (event.button !== 0 || !event.isPrimary ||
          event.composedPath().some(node => node instanceof Element && node.matches('a, button, input, summary'))) return;
      const rect = host.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
    function moveDrag(event) {
      if (!drag || event.pointerId !== drag.id) return;
      layout.x = drag.left + event.clientX - drag.x;
      layout.y = drag.top + event.clientY - drag.y;
      place();
    }
    function endDrag(event) {
      if (!drag || event.pointerId !== drag.id) return;
      drag = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      saveLayout();
    }
    function resize() { place(); saveLayout(); }

    function recoveryLine(batch) {
      const event = batch.lastRecovery;
      if (!event) return '';
      const states = { retrying: '已安排重试', exhausted: '已到尝试上限', skipped: '未提交，已跳过该条' };
      return `\n最近恢复：${event.label}；${states[event.state] || event.state}`
        + (event.maxAttempts ? `（${event.attempt}/${event.maxAttempts}）` : '') + '。';
    }
    // 观察入口只读取筛选和本机批次快照，不触发点击、查询或提交。
    function inspection() {
      try {
        const state = DOM.snapshot();
        const found = state.targets.filter(target => target.found).length;
        const selected = state.targets.filter(target => target.selected).length;
        let message = state.error || (state.pageFound
          ? `筛选${state.ready ? '就绪' : '未就绪'}：找到${found}/3项，已选${selected}/3项。`
          : '当前页面可启动；点击“一键运行”自动进入评价页。');
        const problems = state.pageFound ? state.targets.filter(target => target.error ||
          (target.found && !target.enabled && !target.selected)) : [];
        if (problems.length) message += `\n${problems.map(target =>
          `${target.label}：${target.error || '不可点击'}`).join('；')}。`;
        if (state.otherSelected.length) message += `\n冲突条件：${state.otherSelected.join('、')}。`;
        const batch = Ledger.lastBatch();
        if (batch && Array.isArray(batch.records)) {
          const phases = { querying: '筛选与查询', freezing: '旧版锁定检查范围',
            replying: '逐条检查与回复', completed: '已完成', stopped: '已停止' };
          const records = batch.records;
          const replied = batch.summary?.replied ?? BatchSnapshot.count(batch, 'confirmed');
          const skipped = batch.summary?.skipped ?? records.filter(rec => rec.status?.startsWith('skipped_')).length;
          const uncertain = BatchSnapshot.count(batch, 'submitting') + BatchSnapshot.count(batch, 'submitted_unverified');
          const checked = batch.mode === 'sequential' ? batch.summary?.checked ?? records.length : replied + skipped;
          const limit = batch.mode === 'sequential' ? batch.params?.n ?? '全部' : records.length;
          message += `\n最近批次：${phases[batch.phase] || '未知阶段'}。`
            + `\n已检查${checked}/${limit}条；确认回复${replied}条；跳过${skipped}条。`;
          if (uncertain) message += `\n待核验提交：${uncertain}条。`;
          if (batch.unreadableRows) message += `\n身份或正文不可核验${batch.unreadableRows}条，未操作。`;
          const entryFailed = BatchSnapshot.count(batch, 'skipped_reply_entry_failure');
          if (entryFailed) message += `\n回复入口不可用${entryFailed}条，未发送；可再次运行处理。`;
          if (batch.phase === 'completed' && batch.stopReason === 'results_exhausted') {
            const unfinished = uncertain || batch.unreadableRows || entryFailed ||
              BatchSnapshot.count(batch, 'skipped_pre_submit_failure') || BatchSnapshot.count(batch, 'skipped_pending_history');
            message += unfinished ? '\n结束原因：已遍历当前查询结果；未完成项已单独记录。'
              : '\n结束原因：当前状态全部完成，暂无需要回复的评价。';
          }
          if (batch.error?.message) message += `\n停止原因：${batch.error.message}`;
          if (batch.progress) message += `\n当前步骤：${batch.progress.label}`
            + (batch.progress.wait ? `；本步已等待${Math.floor(batch.progress.wait.elapsedMs / 1000)}秒。` : '。');
          message += recoveryLine(batch);
        } else message += '\n尚无批次记录。';
        if (checkedAt) message += `\n手动检查：${checkedAt}；状态持续自动更新。`;
        return { message, tone: state.error || problems.length || state.otherSelected.length ? 'error' : 'info' };
      } catch (error) {
        return { message: `状态读取失败：${error.message}`, tone: 'error' };
      }
    }

    function reportInspection() {
      try {
        const batch = lastReportBatch();
        let message = '';
        message += DOM.root() ? ['unconditional', 'one-star-all'].includes(batch?.strategy)
          ? '\n无条件举报按1星→2星→3星处理，正文不限，留空目标30条。'
          : '\n一键运行按1星→2星→3星处理；仅匹配无文字评价。'
          : '\n当前页面可启动；一键运行自动进入评价页。';
        if (batch) {
          const phases = { querying: '筛选与查询', reporting: '逐条检查与举报',
            completed: '已完成', stopped: '已停止' };
          const reasons = { target_reached: '成功举报目标已达到',
            daily_report_limit: '平台明确提示今日举报次数已达上限',
            report_reason_repeatedly_disabled: '连续两条评价的举报原因持续不可用，批次已暂停',
            historical_pages: '有星级连续3页均已处理，提前结束；后续页未检查',
            stars_exhausted: '当前状态全部完成：1至3星结果已全部处理，暂无需要处理的评价' };
          const counts = batch.summary;
          const entryFailed = BatchSnapshot.count(batch, 'skipped_report_entry_failure');
          if (batch.stopReason === 'stars_exhausted' && (entryFailed || batch.unreadableRows || counts.pending || counts.skippedPending ||
              BatchSnapshot.count(batch, 'skipped_pre_submit_failure'))) {
            reasons.stars_exhausted = '已遍历所选星级结果；未完成项已单独记录';
          }
          const starState = batch.build && !batch.selectedStar
            ? '尚未核验选中星级' : `当前${batch.star}星`;
          message += `\n本次运行：${phases[batch.phase] || '未知阶段'}；${starState}。`
            + `\n本次成功举报${counts.reported}/${batch.target ?? '全部'}条；检查${counts.checked}条；跳过${counts.skipped}条。`
            + `\n本次待核验${counts.pending ?? 0}条。`;
          if (counts.skippedPending) message += `\n跳过历史待核验${counts.skippedPending}条。`;
          for (const result of batch.starResults || []) {
            if (result.state === 'historical_pages') {
              message += `\n${result.star}星在第${result.stoppedOnPage}页提前结束；后续页未检查。`;
            } else if (result.state === 'exhausted') message += `\n${result.star}星已到末页。`;
          }
          if (entryFailed) message += `\n举报入口不可用${entryFailed}条，未发送；可再次运行处理。`;
          if (batch.unreadableRows) message += `\n身份或正文不可核验${batch.unreadableRows}条，未操作。`;
          if (batch.stopReason) message += `\n结束原因：${reasons[batch.stopReason] || batch.stopReason}。`;
          if (batch.error?.message) message += `\n停止原因：${batch.error.message}`;
          if (batch.progress) message += `\n当前步骤：${batch.progress.label}`
            + (batch.progress.wait ? `；本步已等待${Math.floor(batch.progress.wait.elapsedMs / 1000)}秒。` : '。');
          if (batch.selectedStar) message += `\n已核验选中：${batch.selectedStar}星。`;
          if (batch.queryClickedAt) message += `\n最近查询点击：${new Date(batch.queryClickedAt).toLocaleTimeString('zh-CN', { hour12: false })}。`;
          message += recoveryLine(batch);
        } else message += '\n尚无举报批次记录。';
        try {
          const stats = ReportLedger.stats();
          message += `\n普通举报台账：累计确认${stats.confirmed}条；待核验${stats.uncertain}条。`
            + (stats.uncertain ? '\n普通举报按历史台账跳过待核验评价。' : '');
        } catch (error) { message += `\n普通举报台账：${error.message}`; }
        if (reportCheckedAt) message += `\n手动检查：${reportCheckedAt}；状态持续自动更新。`;
        return { message: message.trim(), tone: batch?.error ? 'error' : 'info' };
      } catch (error) {
        return { message: `举报状态读取失败：${error.message}`, tone: 'error' };
      }
    }

    function mount() {
      if (host?.isConnected) return;
      host = document.createElement('div');
      host.id = Config.panelId;
      // 布局在宿主上设置，样式在Shadow DOM内隔离，不修改站点样式。
      host.style.cssText = 'position:fixed;right:20px;bottom:24px;z-index:2147483000;display:block;';
      shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = `
        <style>
          :host { all: initial; color-scheme: light; font: 13px/1.6 system-ui, "Microsoft YaHei", sans-serif; }
          * { box-sizing: border-box; }
          section { width: min(312px, calc(100vw - 24px)); max-height:calc(100vh - 24px);
            display:flex; flex-direction:column; color: #202534; background: #fff;
            border: 1px solid #e3e5eb; border-radius: 12px; box-shadow: 0 8px 28px #19233d26; overflow: hidden; }
          header { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 10px;
            background: #fff5f4; border-bottom: 1px solid #f2dedc; cursor: grab; touch-action: none; user-select: none; }
          header:active, #minibar:active { cursor: grabbing; }
          strong { font-size: 14px; font-weight: 700; }
          .version-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; font-size: 11px; }
          .version { color: #737c8c; white-space: nowrap; }
          .version-row a { color: #b32c22; cursor: pointer; white-space: nowrap; }
          .version-row a:focus-visible { outline: 2px solid #e02e24; outline-offset: 2px; }
          .window-tools { display: flex; gap: 4px; }
          .window-tools button { font-size: 11px; padding: 4px 6px; }
          section[data-mode="minimized"] { width: min(208px, calc(100vw - 24px)); }
          #minibar { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px;
            background: #fff5f4; cursor: grab; touch-action: none; user-select: none; }
          #minibar strong { font-size: 12px; }
          #compact { padding: 8px 10px; }
          #compact-count { margin: 0 0 6px; font-size: 12px; overflow-wrap: anywhere; }
          #compact-count[data-tone="error"] { color: #b32c22; }
          #compact-stop { width: 100%; color: #b32c22; border-color: #c43a30; background: #fff5f4; }
          button { font: inherit; cursor: pointer; border: 1px solid #dce0e7; background: #fff;
            color: #303746; border-radius: 7px; padding: 6px 9px; }
          button:hover:enabled { border-color: #e02e24; background: #fff5f4; }
          button:focus-visible { outline: 2px solid #e02e24; outline-offset: 2px; }
          button:disabled { opacity: .45; cursor: not-allowed; }
          #mode-switch { display: flex; gap: 6px; padding: 10px 14px 0; }
          #mode-switch button { flex: 1; font-size: 12px; }
          #mode-switch [aria-pressed="true"] { color: #b32c22; border-color: #e02e24; background: #fff5f4; }
          #body, #report-body { padding: 8px 14px 14px; min-height:0; overflow: auto; }
          [hidden] { display: none !important; }
          #status, #report-status { white-space: pre-wrap; overflow-wrap: anywhere; margin: 10px 0 0; font-size: 12px; color: #626b7a; }
          #status[data-tone="success"], #report-status[data-tone="success"] { color: #207442; }
          #status[data-tone="error"], #report-status[data-tone="error"] { color: #b32c22; }
          .tools { display: flex; gap: 6px; margin-top: 9px; }
          .tools button { padding: 4px 9px; font-size: 12px; }
          #inspection, #report-inspection { white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0 0; padding: 8px;
            border-radius: 6px; background: #f6f7fa; font-size: 12px; color: #626b7a; }
          #inspection[data-tone="error"], #report-inspection[data-tone="error"] { color: #b32c22; }
          .hint { color: #737c8c; margin: 9px 0 0; font-size: 11px; }
          label { display: block; font-size: 12px; margin-top: 6px; }
          input, textarea { width: 100%; font: inherit; padding: 6px 8px; border: 1px solid #dce0e7; border-radius: 6px; }
          textarea { resize: vertical; min-height: 110px; }
          .copy-feedback { white-space: pre-wrap; font-size: 11px; margin: 6px 0; }
          #report-unconditional { width: 100%; margin-top: 6px; color: #b32c22; border-color: #e02e24; }
          #run-once, #report-run-once { width: 100%; margin-top: 12px; background: #e02e24; color: white; border-color: #e02e24; }
          #run-once:hover:enabled, #report-run-once:hover:enabled { background: #c8241b; }
          #stop, #report-stop { width: 100%; margin-top: 6px; color: #b32c22; border-color: #c43a30; background: #fff5f4; }
          #stop:hover:enabled, #report-stop:hover:enabled { color: #fff; background: #b32c22; }
          details { margin-top: 9px; font-size: 12px; color: #626b7a; }
          summary { cursor: pointer; }
          #reply-copy, #report-copy { margin: 6px 0 0; overflow-wrap: anywhere; white-space: pre-wrap; }
        </style>
        <section aria-label="PDD评价助手">
          <header id="drag-handle" title="拖动标题栏移动面板">
            <div>
              <strong id="panel-title">PDD 自动筛选回复</strong>
              <div class="version-row">
                <span class="version">${Config.version} · ${Config.channel === 'internal' ? '内部测试' : '公开版'}</span>
                ${Config.channel === 'public' ? `
                  <a href="${Config.publicScriptUrl}" target="_blank" rel="noopener noreferrer"
                    title="在新标签页打开，交由 Tampermonkey 确认">更新脚本</a>
                  <a href="${Config.publicReleaseUrl}" target="_blank" rel="noopener noreferrer"
                    title="打开 GitHub 最新正式发布页">备用下载</a>` : ''}
              </div>
            </div>
            <div class="window-tools">
              <button id="collapse" type="button" aria-controls="body report-body mode-switch" aria-expanded="true">收起</button>
              <button id="minimize" type="button" aria-label="最小化控制面板">最小化</button>
            </div>
          </header>
          <div id="minibar" hidden title="拖动此处移动面板"><strong>PDD 评价助手</strong>
            <button id="restore" type="button" aria-label="恢复控制面板">恢复</button></div>
          <div id="compact" hidden><p id="compact-count" role="status" aria-live="polite"></p>
            <button id="compact-stop" type="button">急停</button></div>
          <div id="mode-switch" role="group" aria-label="执行模式">
            <button id="mode-reply" type="button" aria-pressed="true">自动筛选回复</button>
            <button id="mode-report" type="button" aria-pressed="false">自动举报差评</button>
          </div>
          <div id="body">
            <label for="batch-n">检查数量 N（留空＝全部结果）</label>
            <input id="batch-n" type="text" inputmode="numeric" placeholder="例如 5；N不是回复数量">
            <label for="batch-goods">商品 ID（可选）</label>
            <input id="batch-goods" type="text" inputmode="numeric" placeholder="留空查询全部商品">
            <button id="run-once" type="button">一键运行</button>
            <button id="stop" type="button" aria-describedby="stop-help">急停</button>
            <p id="stop-help" class="hint">停止后续操作；已提交的回复无法撤销。</p>
            <p id="status" role="status" aria-live="polite"></p>
            <div class="tools">
              <button id="refresh" type="button">检查状态</button>
              <button id="export-batch" type="button">导出本机台账</button>
            </div>
            <p id="inspection" role="status" aria-live="polite"></p>
            <details id="reply-details"><summary>查看／编辑统一回复文案</summary>
              <label for="reply-copy">回复文案（1～200字）</label>
              <textarea id="reply-copy" maxlength="200"></textarea>
              <div class="tools"><button id="reply-copy-save" type="button">保存文案</button>
                <button id="reply-copy-reset" type="button">恢复默认</button></div>
              <p id="reply-copy-feedback" class="copy-feedback" role="status">保存后用于下次运行。</p></details>
            <p class="hint">评价页直接运行，其他后台页自动跳转。逐条检查，符合正文条件立即回复；N留空遍历结果。</p>
          </div>
          <div id="report-body" hidden>
            <label for="report-n">举报数量（本次成功数量）</label>
            <input id="report-n" type="text" inputmode="numeric" placeholder="例如 5；一键留空不限，无条件留空30">
            <label for="report-goods">商品 ID（可选）</label>
            <input id="report-goods" type="text" inputmode="numeric" placeholder="留空查询全部商品">
            <button id="report-run-once" type="button">一键运行</button>
            <button id="report-stop" type="button" aria-describedby="report-stop-help">急停</button>
            <p id="report-stop-help" class="hint">停止后续操作；已提交的举报无法撤销。</p>
            <button id="report-unconditional" type="button">无条件举报</button>
            <p class="hint">按1星→2星→3星处理可读取的评价，留空目标为本批确认成功30条。平台限额会立即结束批次。某星级连续3个完整页均已处理时提前结束该星级，后续页可能还有待处理评价。</p>
            <p id="report-status" role="status" aria-live="polite"></p>
            <div class="tools">
              <button id="report-refresh" type="button">检查状态</button>
              <button id="report-export-batch" type="button">导出本机台账</button>
            </div>
            <p id="report-inspection" role="status" aria-live="polite"></p>
            <details id="report-details"><summary>查看／编辑统一举报文案</summary>
              <label for="report-copy">举报文案（20～500字）</label>
              <textarea id="report-copy" maxlength="500"></textarea>
              <div class="tools"><button id="report-copy-save" type="button">保存文案</button>
                <button id="report-copy-reset" type="button">恢复默认</button></div>
              <p id="report-copy-feedback" class="copy-feedback" role="status">保存后用于下次运行。</p></details>
            <p class="hint">一键运行按1星→2星→3星处理正文完全等于“该用户未填写文字评价”的记录。留空遍历全部符合条件的结果，按普通台账跳过历史待核验评价。确认成功表示平台已接收。</p>
          </div>
        </section>`;
      shadow.querySelector('#run-once').addEventListener('click', () => {
        void Workflow.oneClickRun({ n: shadow.querySelector('#batch-n').value,
          goodsId: shadow.querySelector('#batch-goods').value })
          .catch(error => Actions.update({ taskMode: 'reply', tone: 'error', message: error.message }));
      });
      shadow.querySelector('#report-run-once').addEventListener('click', () => {
        void Workflow.startReport({ n: shadow.querySelector('#report-n').value,
          goodsId: shadow.querySelector('#report-goods').value })
          .catch(error => Actions.update({ taskMode: 'report', tone: 'error', message: error.message }));
      });
      shadow.querySelector('#report-unconditional').addEventListener('click', () => {
        void Workflow.startUnconditionalReport({ n: shadow.querySelector('#report-n').value,
          goodsId: shadow.querySelector('#report-goods').value })
          .catch(error => Actions.update({ taskMode: 'report', tone: 'error', message: error.message }));
      });
      for (const taskMode of ['reply', 'report']) {
        shadow.querySelector(`#mode-${taskMode}`).addEventListener('click', () => setTaskMode(taskMode));
      }
      shadow.querySelector('#report-stop').addEventListener('click', () => {
        try { Workflow.cancel(); } catch (error) { Actions.update({ taskMode: 'report', tone: 'error', message: error.message }); }
      });
      shadow.querySelector('#stop').addEventListener('click', () => {
        try { Workflow.cancel(); } catch (error) { Actions.update({ tone: 'error', message: error.message }); }
      });
      shadow.querySelector('#compact-stop').addEventListener('click', () => {
        try { Workflow.cancel(); } catch (error) { Actions.update({ tone: 'error', message: error.message }); }
      });
      shadow.querySelector('#collapse').addEventListener('click', () =>
        setMode(layout.mode === 'collapsed' ? 'expanded' : 'collapsed'));
      shadow.querySelector('#minimize').addEventListener('click', () => {
        setMode('minimized');
        shadow.querySelector('#restore').focus();
      });
      shadow.querySelector('#restore').addEventListener('click', () => {
        setMode('expanded');
        shadow.querySelector('#minimize').focus();
      });
      for (const handle of [shadow.querySelector('#drag-handle'), shadow.querySelector('#minibar')]) {
        handle.addEventListener('pointerdown', beginDrag);
        handle.addEventListener('pointermove', moveDrag);
        handle.addEventListener('pointerup', endDrag);
        handle.addEventListener('pointercancel', endDrag);
        handle.addEventListener('lostpointercapture', endDrag);
      }
      shadow.querySelector('#reply-details').addEventListener('toggle', place);
      shadow.querySelector('#report-details').addEventListener('toggle', place);
      shadow.querySelector('#refresh').addEventListener('click', () => {
        checkedAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        render();
      });
      shadow.querySelector('#export-batch').addEventListener('click', () => {
        void Ledger.exportData().catch(error => Actions.update({ taskMode: 'reply', tone: 'error', message: error.message }));
      });
      shadow.querySelector('#report-refresh').addEventListener('click', () => {
        reportCheckedAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        void ReportLedger.refreshView().then(render).catch(error => {
          Actions.update({ taskMode: 'report', tone: 'error', message: error.message });
          render();
        });
      });
      shadow.querySelector('#report-export-batch').addEventListener('click', () => {
        void ReportLedger.exportData().catch(error => Actions.update({ taskMode: 'report', tone: 'error', message: error.message }));
      });
      for (const kind of ['reply', 'report']) {
        const editor = shadow.querySelector(`#${kind}-copy`);
        const feedback = shadow.querySelector(`#${kind}-copy-feedback`);
        const key = `${kind}Text`;
        try { editor.value = Templates.forRun(kind)[key]; }
        catch (error) {
          editor.value = Templates.defaults()[key];
          modeStatus[kind] = { tone: 'error', message: error.message };
          feedback.textContent = error.message;
        }
        editor.addEventListener('input', () => {
          feedback.textContent = `未保存；当前${editor.value.length}字。点击“保存文案”后用于下次运行。`;
        });
        for (const action of ['save', 'reset']) {
          shadow.querySelector(`#${kind}-copy-${action}`).addEventListener('click', () => {
            try {
              const value = action === 'reset' ? Templates.reset(kind) : Templates.save(kind, editor.value);
              editor.value = value[`${kind}Text`];
              feedback.textContent = `已${action === 'reset' ? '恢复默认并保存' : '保存'}，共${editor.value.length}字。`;
            } catch (error) { feedback.textContent = error.message; }
            place();
          });
        }
      }
      document.body.append(host);
      applyLayout();
      window.addEventListener('resize', resize);
      lastRender = '';
    }

    function render() {
      mount();
      // @match和入口已限定商家后台域名；面板不再依赖评价页地址或筛选DOM。
      const status = Actions.status();
      const reading = inspection();
      const reportReading = reportInspection();
      if (status.taskMode && status.message) modeStatus[status.taskMode] = { tone: status.tone, message: status.message };
      // 高频mutation不反复更新相同的面板内容。
      const fingerprint = JSON.stringify({ status, reading, reportReading, taskMode: layout.taskMode, modeStatus });
      if (fingerprint === lastRender) return;
      lastRender = fingerprint;
      shadow.querySelector('#run-once').disabled = status.busy;
      shadow.querySelector('#batch-n').disabled = status.busy;
      shadow.querySelector('#batch-goods').disabled = status.busy;
      for (const id of ['report-run-once', 'report-unconditional', 'report-n', 'report-goods', 'mode-reply', 'mode-report',
        'reply-copy', 'reply-copy-save', 'reply-copy-reset', 'report-copy', 'report-copy-save', 'report-copy-reset']) {
        shadow.querySelector(`#${id}`).disabled = status.busy;
      }
      const feedback = shadow.querySelector('#status');
      feedback.textContent = modeStatus.reply.message;
      feedback.dataset.tone = modeStatus.reply.tone;
      const details = shadow.querySelector('#inspection');
      details.textContent = reading.message;
      details.dataset.tone = reading.tone;
      shadow.querySelector('#report-status').textContent = modeStatus.report.message;
      shadow.querySelector('#report-status').dataset.tone = modeStatus.report.tone;
      shadow.querySelector('#report-inspection').textContent = reportReading.message;
      shadow.querySelector('#report-inspection').dataset.tone = reportReading.tone;
      let batch;
      try { batch = layout.taskMode === 'report' ? lastReportBatch() : Ledger.lastBatch(); }
      catch { /* 检查状态已显示错误；坏旧快照不阻止新批次覆盖。 */ }
      const counts = batch?.summary;
      const compact = shadow.querySelector('#compact-count');
      const label = status.busy ? '运行中' : batch?.phase === 'stopped' ? '已停止'
        : batch?.phase === 'completed' ? '已完成' : '待运行';
      compact.textContent = `${label}${counts ? layout.taskMode === 'report'
        ? ` · 成功举报${counts.reported}/${batch.target ?? '全部'} · 检查${counts.checked}`
        : ` · 检查${counts.checked} · 回复${counts.replied}` : ''}`;
      compact.dataset.tone = modeStatus[layout.taskMode].tone;
      place();
    }

    function destroy() {
      host?.remove();
      window.removeEventListener('resize', resize);
      drag = null;
      host = null;
      shadow = null;
      lastRender = '';
    }

    function setParams(params, taskMode = 'reply') {
      mount();
      setTaskMode(taskMode);
      shadow.querySelector(taskMode === 'report' ? '#report-n' : '#batch-n').value = params.n === null ? '' : String(params.n);
      shadow.querySelector(taskMode === 'report' ? '#report-goods' : '#batch-goods').value = params.goodsId || '';
    }

    return Object.freeze({ render, destroy, setParams, setTaskMode, taskMode: () => layout.taskMode,
      contains: (node) => Boolean(host && (node === host || host.contains(node))) });
  })();

  const App = (() => {
    let observer;
    let intervalId;
    let debounceId;
    let unsubscribe;
    let started = false;
    let lastUrl = location.href;

    function refresh() {
      if (location.href !== lastUrl) {
        Actions.cancelIfPageChanged();
        lastUrl = location.href;
      }
      Panel.render();
    }

    function schedule() {
      // 一个窗口只排一个刷新任务，避免持续DOM变化让debounce永远延后。
      if (debounceId !== undefined) return;
      debounceId = setTimeout(() => {
        debounceId = undefined;
        refresh();
      }, Config.debounceMs);
    }

    function start() {
      if (started || !document.body) return;
      started = true;
      lastUrl = location.href;
      unsubscribe = Actions.subscribe(Panel.render);
      observer = new MutationObserver((records) => {
        if (records.some((record) => !Panel.contains(record.target))) schedule();
      });
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'disabled', 'aria-disabled', 'inert'],
      });
      intervalId = setInterval(refresh, Config.refreshMs);
      window.addEventListener('popstate', refresh);
      window.addEventListener('hashchange', refresh);
      refresh();
      void Ledger.refreshJournal().catch(() => { /* 运行时显示台账错误。 */ });
      void ReportLedger.refreshView().then(refresh).catch(() => { /* 检查状态与运行会显示具体错误。 */ });
      void ReportDiagnostics.maintain().catch(() => { /* 无条件举报与导出会显示具体错误。 */ });
    }

    function stop() {
      if (!started) return;
      started = false;
      // 页面离开只中断当前执行；正常一键跳转必须保留待执行任务供目标页消费。
      Actions.cancel();
      observer.disconnect();
      clearInterval(intervalId);
      clearTimeout(debounceId);
      debounceId = undefined;
      unsubscribe();
      window.removeEventListener('popstate', refresh);
      window.removeEventListener('hashchange', refresh);
      Panel.destroy();
    }

    // BFCache恢复时重新挂载，避免返回页面后监听失效。
    window.addEventListener('pagehide', stop);
    window.addEventListener('pageshow', event => {
      if (event.persisted) Workflow.restoreNavigation();
      start();
    });
    return Object.freeze({ start });
  })();

  // 可选的本页编排接口；提交只操作DOM，查询响应仅作只读核验。
  Object.defineProperty(window, Config.apiName, {
    configurable: false,
    writable: false,
    value: Object.freeze({
      version: Config.version,
      build: Object.freeze({ channel: Config.channel, branch: Config.branch, baseVersion: Config.baseVersion }),
      readTiming: Timing.snapshot,
      readState: DOM.snapshot,
      startBatch: Workflow.start,
      oneClickRun: Workflow.oneClickRun,
      startReportBatch: Workflow.startReport,
      startUnconditionalReportBatch: Workflow.startUnconditionalReport,
      startOneStarReportBatch: Workflow.startOneStarReport,
      oneClickReportRun: Workflow.startReport,
      readReportBatch: () => structuredClone(lastReportBatch()),
      readUnconditionalReportDiagnostics: ReportDiagnostics.read,
      refreshReportJournal: ReportLedger.refreshView,
      readReportJournal: ReportLedger.journal,
      readReportStats: ReportLedger.stats,
      readTemplates: Templates.snapshot,
      saveTemplate: Templates.save,
      exportReportLedger: ReportLedger.exportData,
      resolveReportSubmission: ReportLedger.resolve,
      exportLedger: Ledger.exportData,
      readBatch: () => structuredClone(Ledger.lastBatch()),
      readSubmissionJournal: Ledger.journal,
      refreshSubmissionJournal: Ledger.refreshJournal,
      resolveSubmission: Ledger.resolve,
      select: Actions.select,
      selectAll: Actions.selectAll,
      cancel: Workflow.cancel,
    }),
  });

  function boot() {
    App.start();
    void Workflow.continueNavigation();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
