/* 毎日 00:05 JST に、tebukuro.me の Deploy ワークフロー（.github/workflows/deploy.yml）を起動する。
   GitHub Actions の schedule は混雑で何時間も遅れたり飛ばされたりするので、時刻どおりに動く
   Cloudflare の Cron Trigger から workflow_dispatch を呼ぶ。deploy.yml の schedule は予備として残す。 */

const DISPATCH_URL =
  'https://api.github.com/repos/tebukurokun/tebukurokun.github.io/actions/workflows/deploy.yml/dispatches';
const REF = 'master';

/** @param {string} token */
async function dispatch(token) {
  const res = await fetch(DISPATCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      // GitHub の API は User-Agent がないリクエストを断る
      'User-Agent': 'tebukuro-deploy-trigger',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: REF }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`);
    // 401 / 403 / 404 / 422（トークン切れ・権限不足・ワークフロー名違い）はやり直しても直らない
    error.retryable = res.status >= 500 || res.status === 429;
    throw error;
  }
}

export default {
  /**
   * @param {{ cron: string, scheduledTime: number }} controller
   * @param {{ GITHUB_TOKEN?: string }} env
   */
  async scheduled(controller, env) {
    if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN が設定されていない');
    let lastError;
    // 一時的な失敗に備えて、間をあけて 3 回まで試す
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await dispatch(env.GITHUB_TOKEN);
        console.log(`Deploy を起動した（cron "${controller.cron}"、${attempt} 回目）`);
        return;
      } catch (e) {
        lastError = e;
        console.warn(`起動に失敗（${attempt} 回目）:`, String(e));
        if (!e?.retryable && !(e instanceof TypeError) && e?.name !== 'TimeoutError') break;
        if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 10_000));
      }
    }
    // 投げると Cloudflare のログで cron の実行が失敗として残る
    throw lastError;
  },
};
