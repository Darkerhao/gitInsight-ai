import { test as base, expect } from '@playwright/test';
import { DEFAULT_AI_PROFILE, DEFAULT_AUTO_SYNC_CONFIG, DEFAULT_AUTO_SYNC_TASK_CONFIG, DEFAULT_FEISHU_FORM_CONFIG } from '../../src/shared/types';
import type { AutoSyncState, GenerateReportParams, SaveDailyReportPayload, SyncFeishuDailyPayload } from '../../src/shared/types';
import type { AppUpdateState } from '../../src/shared/appUpdate';
import { COIN_SHOP_ITEMS } from '../../src/shared/coinWorkshop';
import type { CoinTransaction, CoinWorkshopSnapshot } from '../../src/shared/coinWorkshop';

declare global {
  interface Window {
    reportTest: {
      generateFailures: number;
      publishFailures: number;
      saveFailure: boolean;
      configFailure: boolean;
      configReadFailure: boolean;
      configSaves: number;
      repositoryScans: number;
      finishRepositoryScan: () => void;
      emitAutoSync: (state: AutoSyncState) => void;
      backupOutcome: 'canceled' | 'error' | 'success';
      backupCalls: Array<'export' | 'restore'>;
      generations: GenerateReportParams[];
      saves: SaveDailyReportPayload[];
      submissions: SyncFeishuDailyPayload[];
      updateState: AppUpdateState;
      updateChecks: number;
      updateDownloads: number;
      updateInstalls: number;
      updateFailure: boolean;
      updatePreferenceFailure: boolean;
      openedLinks: string[];
      emitUpdate: (patch: Partial<AppUpdateState>) => void;
      coinFailure: boolean;
      coinReadFailure: boolean;
      coinPurchases: string[];
      coinEquips: string[];
      maturePlants: () => void;
    };
  }
}

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(({ ai, autoSync, task, feishu, coinCatalog }) => {
      const params = new URLSearchParams(location.search);
      localStorage.setItem('gitinsight:welcome-finished', 'true');
      localStorage.setItem('gitinsight:welcome-animation-enabled', params.has('welcome') ? 'true' : 'false');
      const repos = [{ name: 'Project A', path: '/workspace/a' }, { name: 'Project B', path: '/workspace/b' }];
      const config = {
        workspaceDir: '/workspace', workspaceDirs: ['/workspace'], selectedRepoPaths: repos.map((repo) => repo.path),
        ignoredRepoPaths: [], pinnedRepoPaths: [], repoDisplayNames: {}, reporterName: '测试用户', gitAuthorEmail: '',
        aiBaseUrl: '', aiApiKey: '', aiModel: '', aiBaseUrlOptions: [], aiModelOptions: [],
        aiProfiles: [{ ...ai, enabled: params.has('aiReady'), apiKey: params.has('aiReady') ? 'test-key' : '' }], activeAiProfileId: ai.id,
        feishuForm: { ...feishu, endpoint: 'https://example.invalid', shareToken: 'test', projectFieldId: 'project', projectOptionId: 'target', projectName: '测试项目' },
        autoSync: { ...autoSync, enabled: false, tasks: params.has('autoSyncTask') ? [{ ...task, id: 'saved-task', name: '已有任务', repoPaths: ['/workspace/a'] }] : [] },
      };
      const state: Window['reportTest'] = window.reportTest = {
        generateFailures: 0, publishFailures: 0, saveFailure: false, configFailure: false,
        configReadFailure: params.has('configReadFailure'), configSaves: 0, emitAutoSync: () => {},
        repositoryScans: 0, finishRepositoryScan: () => {},
        backupOutcome: 'canceled', backupCalls: [],
        generations: [], saves: [], submissions: [],
        updateState: {
          status: 'idle', supported: true, autoUpdate: false, currentVersion: '3.8.8', latestVersion: '',
          releaseNotes: '', releaseDate: '', lastCheckedAt: '', message: '', progress: null,
        },
        updateChecks: 0, updateDownloads: 0, updateInstalls: 0, updateFailure: false,
        updatePreferenceFailure: false, openedLinks: [], emitUpdate: () => {},
        coinFailure: false, coinReadFailure: false, coinPurchases: [], coinEquips: [], maturePlants: () => {},
      };
      const today = new Date().toLocaleDateString('sv-SE');
      const now = new Date().toISOString();
      const initialCoins = Number(params.get('coinsBalance') ?? 1000000);
      let coinData: { snapshot: CoinWorkshopSnapshot; transactions: CoinTransaction[] } = JSON.parse(localStorage.getItem('test:coin-workshop') || 'null') || {
        snapshot: {
          wallet: { wallet: { coins: initialCoins, lastCheckinDate: '', streak: 0, updatedAt: now }, today, checkedInToday: false },
          ownedItemIds: ['theme-default', 'pot-default'], equippedThemeId: 'theme-default', equippedPotId: 'pot-default', plants: [],
          summary: { todayIncome: initialCoins, todaySpent: 0, totalIncome: initialCoins, totalSpent: 0 },
        },
        transactions: [{ id: 1, type: 'import', amount: initialCoins, balanceAfter: initialCoins, reason: '迁移本地码币钱包', refKey: 'localStorage', createdAt: now }],
      };
      const walletListeners = new Set<(snapshot: CoinWorkshopSnapshot['wallet']) => void>();
      function persistCoins() {
        localStorage.setItem('test:coin-workshop', JSON.stringify(coinData));
        walletListeners.forEach(listener => listener(structuredClone(coinData.snapshot.wallet)));
      }
      function addCoinEntry(amount: number, reason: string, refKey: string, type = 'spend') {
        coinData.snapshot.wallet.wallet.coins += amount;
        coinData.transactions.push({ id: coinData.transactions.length + 1, type, amount,
          balanceAfter: coinData.snapshot.wallet.wallet.coins, reason, refKey, createdAt: now });
        const summary = coinData.snapshot.summary;
        if (amount > 0) { summary.todayIncome += amount; summary.totalIncome += amount; }
        else { summary.todaySpent -= amount; summary.totalSpent -= amount; }
      }
      if (params.has('coinHistory') && coinData.transactions.length === 1) {
        for (let entry = 0; entry < 14; entry++) addCoinEntry(entry % 2 ? -40 : 100, entry % 2 ? '观看视觉特效' : '每日签到', String(entry), entry % 2 ? 'spend' : 'checkin');
      }
      state.maturePlants = () => {
        coinData.snapshot.plants.forEach(plant => { plant.growthDays = plant.requiredDays; });
        persistCoins();
      };
      async function metadata<T>(value: T): Promise<T> {
        if (params.get('feishu') === 'hanging') return new Promise(() => {});
        if (params.get('feishu') === 'failed') throw new Error('Feishu offline');
        return value;
      }
      let id = 100;
      window.api = {
        getAppUpdateState: async () => state.updateState,
        onAppUpdateState: listener => {
          state.emitUpdate = patch => { Object.assign(state.updateState, patch); listener(structuredClone(state.updateState)); };
          return () => { state.emitUpdate = () => {}; };
        },
        checkForAppUpdates: async () => {
          state.updateChecks++;
          if (state.updateFailure) throw new Error('无法连接更新服务，请重试');
          state.emitUpdate({ status: 'not-available', lastCheckedAt: '2026-10-09T00:00:00.000Z', message: '' });
          return state.updateState;
        },
        downloadAppUpdate: async () => {
          state.updateDownloads++;
          state.emitUpdate({ status: 'downloading', progress: { percent: 37, transferred: 37 * 1048576, total: 100 * 1048576, bytesPerSecond: 2 * 1048576 } });
          return state.updateState;
        },
        setAutomaticUpdates: async enabled => {
          if (state.updatePreferenceFailure) throw new Error('无法保存更新设置');
          state.emitUpdate({ autoUpdate: enabled });
          return state.updateState;
        },
        installAppUpdate: async () => { state.updateInstalls++; },
        openAppLink: async link => { state.openedLinks.push(link); },
        loadConfig: async () => {
          if (state.configReadFailure) throw new Error('配置文件损坏，请修复 config.json');
          return config;
        },
        saveConfig: async (value) => {
          if (state.configFailure) throw new Error('config unavailable');
          state.configSaves++;
          return value;
        },
        scanRepositories: async () => {
          state.repositoryScans++;
          if (params.get('repos') === 'hanging') await new Promise<void>(resolve => { state.finishRepositoryScan = resolve; });
          return repos;
        },
        listFeishuFields: async (payload) => { structuredClone(payload); return metadata([]); },
        listFeishuProjects: async (payload) => { structuredClone(payload); return metadata([{ id: 'target', name: '测试项目' }]); },
        listDailyReports: async () => [], listSyncLogs: async () => [], listErrorLogs: async () => [],
        getDailyReport: async () => null,
        loadRoleMaterial: async () => null,
        loadMaterialReport: async () => null,
        queryHistoryLogs: async () => ({ records: [], total: 0, page: 1, pageSize: 10 }),
        listHistoryProjects: async () => [],
        listWeeklyReflectionProjects: async () => [],
        listWeeklyReflectionSources: async () => [],
        listWeeklyReflections: async () => [],
        listWeeklySummarySources: async () => [],
        listWeeklySummaries: async () => [],
        getTimelineSnapshot: async () => ({ records: [], days: [], total: 0,
          summary: { activeDays: 0, totalCommits: 0, totalFiles: 0, milestones: 0, projects: [] } }),
        getStorageInfo: async () => ({ appName: '码迹AI', appVersion: '3.8.8',
          userDataPath: 'C:\\tests\\profile', databasePath: 'C:\\tests\\profile\\gitinsight.db',
          reportsCount: 0, syncLogsCount: 0, errorLogsCount: 0 }),
        exportDataBackup: async () => {
          state.backupCalls.push('export');
          if (state.backupOutcome === 'error') throw new Error('备份文件写入失败');
          return { canceled: state.backupOutcome === 'canceled', filePath: '/backups/local-backup.json' };
        },
        restoreDataBackup: async () => {
          state.backupCalls.push('restore');
          if (state.backupOutcome === 'error') throw new Error('备份文件无效，当前数据未更改');
          return { canceled: state.backupOutcome === 'canceled' };
        },
        getAutoSyncState: async () => ({ ...config.autoSync, tasks: config.autoSync.tasks.map((item) => ({ ...item, nextRunAt: '', isRunning: false })), isRunning: false }),
        onAutoSyncUpdated: (listener) => { state.emitAutoSync = listener; return () => { state.emitAutoSync = () => {}; }; },
        onFeishuAuthUpdated: () => () => {},
        getCheckinWalletSnapshot: async () => structuredClone(coinData.snapshot.wallet),
        onCheckinWalletUpdated: listener => { walletListeners.add(listener); return () => { walletListeners.delete(listener); }; },
        runDailyCheckin: async () => {
          const snapshot = coinData.snapshot.wallet;
          const rewardCoins = snapshot.checkedInToday ? 0 : 488888;
          if (rewardCoins) {
            addCoinEntry(rewardCoins, '每日签到', today, 'checkin');
            snapshot.wallet.lastCheckinDate = today;
            snapshot.wallet.streak++;
            snapshot.checkedInToday = true;
            persistCoins();
          }
          return { ...structuredClone(snapshot), rewardCoins };
        },
        getCoinWorkshop: async () => {
          if (state.coinReadFailure) throw new Error('工坊数据读取失败');
          return structuredClone(coinData.snapshot);
        },
        purchaseCoinItem: async itemId => {
          state.coinPurchases.push(itemId);
          if (state.coinFailure) throw new Error('购买保存失败，请重试');
          const item = coinCatalog.find(item => item.id === itemId)!;
          if (coinData.snapshot.wallet.wallet.coins < item.price) throw new Error('码币不足');
          if (item.kind === 'seed') {
            if (coinData.snapshot.plants.filter(plant => !plant.harvestedAt).length >= 3) throw new Error('生长位已满');
            coinData.snapshot.plants.push({ id: coinData.snapshot.plants.length + 1, seedId: item.id,
              plantedAt: now, harvestedAt: null, growthDays: 0, requiredDays: item.growthDays! });
          } else if (!coinData.snapshot.ownedItemIds.includes(itemId)) coinData.snapshot.ownedItemIds.push(itemId);
          else return structuredClone(coinData.snapshot);
          addCoinEntry(-item.price, `购买${item.name}`, itemId);
          persistCoins();
          return structuredClone(coinData.snapshot);
        },
        equipCoinItem: async itemId => {
          state.coinEquips.push(itemId);
          if (state.coinFailure) throw new Error('装扮保存失败，请重试');
          const item = coinCatalog.find(item => item.id === itemId)!;
          if (!coinData.snapshot.ownedItemIds.includes(itemId)) throw new Error('尚未拥有此装扮');
          if (item.kind === 'theme') coinData.snapshot.equippedThemeId = itemId;
          else coinData.snapshot.equippedPotId = itemId;
          persistCoins();
          return structuredClone(coinData.snapshot);
        },
        harvestCoinPlant: async plantId => {
          if (state.coinFailure) throw new Error('收藏保存失败，请重试');
          const plant = coinData.snapshot.plants.find(plant => plant.id === plantId)!;
          if (plant.growthDays < plant.requiredDays) throw new Error('植物尚未成熟');
          plant.harvestedAt = now;
          persistCoins();
          return structuredClone(coinData.snapshot);
        },
        listCoinTransactions: async query => {
          if (state.coinReadFailure) throw new Error('收支明细读取失败');
          const filtered = coinData.transactions.filter(item => query?.type === 'income' ? item.amount > 0 : query?.type === 'spend' ? item.amount < 0 : true).slice().reverse();
          const page = query?.page || 1, pageSize = query?.pageSize || 10;
          return { records: structuredClone(filtered.slice((page - 1) * pageSize, page * pageSize)), total: filtered.length, page, pageSize };
        },
        getZoomFactor: async () => 1,
        generateReport: async (payload) => {
          state.generations.push(payload);
          if (state.generateFailures > 0) { state.generateFailures -= 1; throw new Error('generation failed'); }
          const repo = repos.find((item) => item.path === payload.repoPaths[0])!;
          return {
            report: `今日工作内容：\n1. ${repo.name} 修复列表查询，验证分页结果。`, repos: [repo],
            commits: [{ hash: 'abc', message: '修复列表查询', author: '测试用户', date: payload.date, files: ['list.ts'] }],
            generatedAt: new Date().toISOString(), historyId: ++id,
            timeRange: { startDateTime: payload.startDateTime, endDateTime: payload.endDateTime, label: '测试范围' },
            rawInput: { gitLogs: '', files: '', diff: '' },
          };
        },
        saveDailyReport: async (payload) => {
          structuredClone(payload);
          state.saves.push(payload);
          if (state.saveFailure) throw new Error('disk unavailable');
          return { ...payload, id: payload.id ?? ++id };
        },
        checkFeishuDuplicate: async () => ({ available: true, matches: 0 }),
        syncFeishuDaily: async (payload) => {
          structuredClone(payload);
          state.submissions.push(payload);
          if (payload.report.includes('Project B') && state.publishFailures > 0) {
            state.publishFailures -= 1;
            throw new Error('remote unavailable');
          }
          return { success: true };
        },
      } as typeof window.api;
    }, { ai: DEFAULT_AI_PROFILE, autoSync: DEFAULT_AUTO_SYNC_CONFIG, task: DEFAULT_AUTO_SYNC_TASK_CONFIG, feishu: DEFAULT_FEISHU_FORM_CONFIG, coinCatalog: COIN_SHOP_ITEMS });
    await use(page);
  },
});
export { expect };
