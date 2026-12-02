import { basename } from 'node:path';
import { getRepoDisplayName } from '../../src/shared/repositoryName.js';
import type { CommitEntry, GenerateReportParams, ReportResult, ReportTimeRange, StructuredReportMetadata } from '../../src/shared/types.js';
import { callAiReport, callAiStructuredExtract, resolveAiConfig } from './aiClient.js';
import { loadConfig } from './config.js';
import { recordGeneratedReport } from './database.js';
import { nextDateString, normalizeDateTimeValue, parseLocalDateTimeMs, formatDateTimeForDisplay, type NormalizedReportTimeRange } from './dateUtils.js';
import { collectGitData, formatCollectedGitData } from './gitCollect.js';

export function normalizeReportTimeRange(params: GenerateReportParams): NormalizedReportTimeRange {
  const startDateTime = normalizeDateTimeValue(params.startDateTime || `${params.date}T00:00:00`);
  const endDateTime = normalizeDateTimeValue(params.endDateTime || `${nextDateString(params.date)}T00:00:00`);
  const startMs = parseLocalDateTimeMs(startDateTime);
  const endMs = parseLocalDateTimeMs(endDateTime);

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new Error('提交时间段格式不正确');
  }
  if (startMs >= endMs) {
    throw new Error('提交时间段的结束时间必须晚于开始时间');
  }

  return {
    startDateTime,
    endDateTime,
    startMs,
    endMs,
    label: `${formatDateTimeForDisplay(startDateTime)} 至 ${formatDateTimeForDisplay(endDateTime)}`,
  };
}


export function formatNumbered(items: string[]) {
  return items.map((item, index) => `${index + 1}. ${item}`).join('\n');
}


function stripConventionalCommitPrefix(message: string) {
  return message.replace(/^(\w+)(\(.+?\))?:\s*/, '').trim();
}


function getCommitScope(message: string) {
  return message.match(/^\w+\((.+?)\):/)?.[1]?.trim();
}


function getFileModuleName(filePath: string) {
  const parts = filePath.replace(/\\/g, '/').split('/').filter(Boolean);
  const fileName = parts.at(-1);
  if (!fileName) return '';

  const baseName = fileName.replace(/\.[^.]+$/, '');
  if (baseName && baseName !== 'index') return baseName;

  const ignoredParts = new Set(['src', 'renderer', 'main', 'electron', 'components', 'composables', 'views', 'assets', 'shared', 'types']);
  return [...parts].reverse().find((part) => !ignoredParts.has(part) && !part.includes('.')) || '';
}


function getCommitModuleName(commit: CommitEntry, repoNames: string[]) {
  return normalizeModuleName(getCommitScope(commit.message) || commit.files.map(getFileModuleName).find(Boolean) || repoNames[0] || '当前项目');
}


function normalizeModuleSegment(name: string) {
  return name
    .replace(/[【】"'“”`]/g, '')
    .replace(/\.(vue|tsx?|jsx?|mjs|cjs|json|css|scss|less|html)$/i, '')
    .replace(/[，。；：:、\s].*$/, '')
    .trim()
    .slice(0, 30);
}


function isGenericModuleName(name: string) {
  return ['xxx', '相关模块', '当前模块', '当前项目', '模块/功能', '一级模块', '页面或场景', '具体功能'].includes(name)
    || name.includes('一级模块')
    || name.includes('页面或场景')
    || name.includes('具体功能');
}


function formatModulePath(segments: string[]) {
  const normalizedSegments = segments
    .map(normalizeModuleSegment)
    .filter((segment) => segment && !isGenericModuleName(segment))
    .filter((segment, index, list) => index === 0 || segment !== list[index - 1]);

  return normalizedSegments.slice(0, 3).join(' / ');
}


function normalizeModuleName(name: string) {
  const cleaned = name.replace(/[【】"'“”`]/g, '').replace(/^模块\/功能[：:]/, '').trim();
  const segments = cleaned.split(/\s*(?:\/|>|→|->|｜|\|)\s*/);
  return formatModulePath(segments) || normalizeModuleSegment(cleaned);
}


function stripModuleLabel(content: string) {
  return content.replace(/^【(?:模块\/功能[：:])?[^】]+】/, '').trim();
}


function readModuleLabel(content: string) {
  return content.trimStart().match(/^【(?:模块\/功能[：:])?([^】]+)】/)?.[1]?.trim() || '';
}


function getModuleNameFromWorkContent(content: string) {
  const withoutLabel = stripModuleLabel(content);
  const normalized = withoutLabel.replace(/^(修复|优化|新增|调整|完善|实现|完成|处理|解决|更新|重构|联调|对接|支持|补充|梳理|改造|升级|排查|恢复|统一|移除|增加)/, '');
  const hierarchyByDe = normalized.match(
    /^(.{2,24}?(?:大屏|系统|平台|中心|工作台|看板|管理|模块))的(.{2,24}?(?:页面|场景|列表|详情|表单|弹窗|看板|模块|功能))的(.{2,30}?(?:页面|列表|详情|表单|弹窗|看板|配置|接口|权限|任务|报表|图表|组件|特效|字段|流程|功能))/,
  );
  if (hierarchyByDe) {
    const moduleName = formatModulePath([hierarchyByDe[1], hierarchyByDe[2], hierarchyByDe[3]]);
    if (moduleName) return moduleName;
  }

  const compactHierarchy = normalized.match(
    /^(.{2,24}?(?:大屏|系统|平台|中心|工作台|看板|管理|模块)).{0,8}?(.{2,18}?(?:页面|场景)).{0,8}?(.{2,30}?(?:列表|详情|表单|弹窗|看板|配置|接口|权限|任务|报表|图表|组件|特效|字段|流程|功能))/,
  );
  if (compactHierarchy) {
    const moduleName = formatModulePath([compactHierarchy[1], compactHierarchy[2], compactHierarchy[3]]);
    if (moduleName) return moduleName;
  }

  const pageMatch = normalized.match(
    /^(.{2,30}?(?:页面|列表|详情|表单|弹窗|看板|管理|中心|配置|工作台|日报生成|历史日志|同步任务|接口|权限|登录|同步|任务|报表|图表|组件|特效|字段|流程|功能))/,
  );
  const moduleName = normalizeModuleName(pageMatch?.[1] || '');
  return moduleName && !isGenericModuleName(moduleName) ? moduleName : '';
}


function inferWorkItemModuleName(content: string, commits: CommitEntry[], repoNames: string[], itemIndex: number) {
  const contentModuleName = getModuleNameFromWorkContent(content);
  if (contentModuleName) return contentModuleName;

  const matchedCommit = commits.find((commit) => {
    const topic = stripConventionalCommitPrefix(commit.message);
    const moduleName = getCommitModuleName(commit, repoNames);
    return (topic.length >= 4 && content.includes(topic.slice(0, 12))) || (moduleName.length >= 2 && content.includes(moduleName));
  });
  if (matchedCommit) return getCommitModuleName(matchedCommit, repoNames);

  const indexedCommit = commits[itemIndex];
  return indexedCommit ? getCommitModuleName(indexedCommit, repoNames) : repoNames[0] || '当前项目';
}


function getConcreteModuleLabel(content: string) {
  const label = readModuleLabel(content);
  const normalizedLabel = normalizeModuleName(label || '');
  return normalizedLabel && !isGenericModuleName(normalizedLabel) ? normalizedLabel : '';
}


function ensureReportWorkItemModuleLabels(report: string, commits: CommitEntry[], repoNames: string[]) {
  let inWorkSection = false;
  let workItemIndex = 0;
  const sectionTitlePattern = /^(工作成果|工作时长|明日计划|汇报人|日期|时间范围|AI提示)[：:]/;

  return report
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (/^今日工作内容[：:]/.test(trimmed)) {
        inWorkSection = true;
        workItemIndex = 0;
        return line;
      }
      if (inWorkSection && sectionTitlePattern.test(trimmed)) {
        inWorkSection = false;
        return line;
      }
      if (!inWorkSection) return line;

      const itemMatch = line.match(/^(\s*(?:\d+[.、]|[-*])\s*)(.+)$/);
      if (!itemMatch) return line;

      const currentIndex = workItemIndex;
      workItemIndex += 1;
      const prefix = itemMatch[1];
      const content = itemMatch[2].trimStart();
      const contentWithoutLabel = stripModuleLabel(content);
      const existingLabel = getConcreteModuleLabel(content);
      const inferredModuleName = inferWorkItemModuleName(contentWithoutLabel, commits, repoNames, currentIndex);
      const moduleName = existingLabel && (existingLabel.includes(' / ') || !inferredModuleName.includes(' / '))
        ? existingLabel
        : inferredModuleName;
      return `${prefix}【${moduleName}】${contentWithoutLabel}`;
    })
    .join('\n');
}


function normalizeManualWorkItems(content: string) {
  return content
    .split(/\r?\n/)
    .map((item) => item.replace(/^\s*(?:[-*]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean);
}


export function fallbackReport(
  repoNames: string[],
  date: string,
  reporterName: string,
  commits: CommitEntry[],
  timeRange: ReportTimeRange,
  manualWorkContent = '',
) {
  const manualWorkItems = normalizeManualWorkItems(manualWorkContent);
  const commitWorkItems = commits.map((commit) => {
    const moduleName = getCommitModuleName(commit, repoNames);
    const topic = stripConventionalCommitPrefix(commit.message) || moduleName;
    return `【${moduleName}】${topic}`;
  });
  const workItems = [
    ...manualWorkItems.map((item) => readModuleLabel(item) ? item : `【非代码工作 / 工作补充】${item}`),
    ...commitWorkItems,
  ];

  return [
    '今日工作内容：',
    '',
    formatNumbered(workItems.length ? workItems : ['暂无可用工作记录，请补充实际工作内容。']),
    '',
    '工作成果：',
    '',
    '1. 待补充（请确认实际工作成果）',
    '',
    '工作时长：',
    '',
    '待补充（请填写实际工作时长）',
    '',
    '明日计划：',
    '',
    '1. 待补充（请填写实际明日计划）',
    '',
    `汇报人：${reporterName}`,
    `日期：${date}`,
    `时间范围：${timeRange.label}`,
  ].join('\n');
}


export async function generateReport(params: GenerateReportParams, signal?: AbortSignal): Promise<ReportResult> {
  signal?.throwIfAborted();
  const config = await loadConfig();
  signal?.throwIfAborted();
  const aiConfig = resolveAiConfig(config, params.aiProfileId);
  if (params.promptStyle === 'custom') {
    if (!params.customPrompt?.trim()) throw new Error('请填写自定义日报提示词');
    if (!aiConfig.aiApiKey) throw new Error('自定义提示词需要先配置并启用 AI');
  }
  const generatedAt = new Date().toISOString();
  const timeRange = normalizeReportTimeRange(params);
  const repos = params.repoPaths.map((repoPath) => ({ name: basename(repoPath), path: repoPath }));
  const sourceNames = repos.map(repo => {
    const label = getRepoDisplayName(repo, config.repoDisplayNames);
    return label === repo.name ? label : `${label}（${repo.name}）`;
  });
  const collectedRepoData = await Promise.all(params.repoPaths.map((repoPath) => (
    collectGitData(repoPath, timeRange, params.reporterName, params.gitAuthorEmail)
  )));
  signal?.throwIfAborted();
  const repoDataList = collectedRepoData.map((item) => formatCollectedGitData(item.commits));
  const commits = repoDataList.flatMap((item) => item.commits);
  const allCommitsCount = collectedRepoData.reduce((total, item) => total + item.totalCommits, 0);
  const rawInput = {
    gitLogs: repoDataList
      .map((item, index) => `## ${sourceNames[index]}\n${item.gitLogs || '该时间段无记录'}`)
      .join('\n\n'),
    files: [...new Set(repoDataList.flatMap((item) => item.files.split('\n').filter(Boolean)))].join('\n'),
    diff: repoDataList
      .map((item, index) => `## ${sourceNames[index]}\n${item.diff || '该时间段无代码变更摘要'}`)
      .join('\n\n')
      .slice(0, 12000),
    ...(params.manualWorkContent?.trim() ? { manualWorkContent: params.manualWorkContent.trim() } : {}),
  };

  if (!commits.length && !rawInput.manualWorkContent) {
    const matchedTip = allCommitsCount
      ? `所选时间段存在 ${allCommitsCount} 条提交记录，但没有匹配到汇报人“${params.reporterName}”或 Git 作者邮箱“${params.gitAuthorEmail?.trim() || '未配置'}”的提交。`
      : '所选时间段未采集到代码提交记录。';
    const report = `${fallbackReport(repos.map((item) => item.name), params.date, params.reporterName, commits, timeRange)}\n\nAI提示：${matchedTip}请确认工作日期、仓库路径、汇报人名称或 Git 作者邮箱，或补充实际非代码工作。`;

    const result = { report, commits, repos, generatedAt, timeRange, rawInput };
    signal?.throwIfAborted();
    const record = await recordGeneratedReport(params, result);
    return { ...result, historyId: record.id };
  }

  let report = '';
  if (aiConfig.aiApiKey) {
    try {
      report = await callAiReport(aiConfig, rawInput, timeRange, params.promptStyle, signal, params.customPrompt);
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Error && error.name === 'AbortError') throw error;
      if (params.promptStyle === 'custom') throw error;
      report = fallbackReport(repos.map((item) => item.name), params.date, params.reporterName, commits, timeRange, rawInput.manualWorkContent);
      report = `${report}\n\nAI提示：${error instanceof Error ? error.message : '调用失败'}`;
    }
  } else {
    report = fallbackReport(repos.map((item) => item.name), params.date, params.reporterName, commits, timeRange, rawInput.manualWorkContent);
    const profileLabel = aiConfig.aiProfileName ? `“${aiConfig.aiProfileName}”` : '当前 AI 配置';
    report = `${report}\n\nAI提示：请先在 AI 设置中为${profileLabel}配置 OpenAI 兼容接口与 API Key。`;
  }
  signal?.throwIfAborted();
  if (params.promptStyle !== 'custom') {
    report = ensureReportWorkItemModuleLabels(report, commits, repos.map((item) => item.name));
  }

  // 二次 AI 调用：从日报文本中提取结构化元数据（失败不影响主流程）
  let structuredJson: StructuredReportMetadata | undefined;
  if (aiConfig.aiApiKey) {
    const extracted = await callAiStructuredExtract(aiConfig, report, signal);
    if (extracted) structuredJson = extracted;
  }

  const result = { report, commits, repos, generatedAt, timeRange, rawInput, structuredJson };
  signal?.throwIfAborted();
  const record = await recordGeneratedReport(params, result);
  return { ...result, historyId: record.id };
}
