import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { DEFAULT_CUSTOM_REPORT_PROMPT } from '@shared/reportPrompt';
import type { ReportPromptStyle } from '@shared/types';

export interface PromptTemplate {
  id: string;
  name: string;
  prompt: string;
}

function scenario(id: string, name: string, instruction: string): PromptTemplate {
  return { id, name, prompt: [
    '根据所选仓库的提交、变更和补充工作撰写中文日报。保留具体业务对象、实际动作和进度，只写输入能证实的事实。',
    '首行单独写“今日工作内容：”，所有工作条目及其分组都放在此标题下。',
    instruction,
    '最后单独列“工作成果：”和“明日计划：”。只写已证实的结果和明确提供的安排，缺少依据时写“待补充”。',
  ].join('\n\n') };
}

export const builtInTemplates: PromptTemplate[] = [
  { id: 'general', name: '通用研发日报', prompt: DEFAULT_CUSTOM_REPORT_PROMPT },
  scenario('full-stack', '前后端合篇', '根据仓库名称、代码变更及用户说明，将有依据的工作分别放在“前端日报”和“后端日报”两个小标题下，各自从 1 编号。一个功能涉及两端时分别写各端动作。无工作的一端省略，归属不明或跨端协作的事项单列“其他工作”，每项只写一次。'),
  scenario('frontend', '前端开发', '按页面和业务功能编号，描述布局、交互、表单校验、状态处理或接口接入的具体变化。区分静态页面、模拟数据、已接入接口和已实际验证的范围。'),
  scenario('backend', '后端开发', '按业务模块编号，说明接口、数据处理、权限、存储或任务调度的实际改动。涉及契约变更时写清已知的参数或返回值，区分实现与联调结果。'),
  scenario('projects', '多项目汇总', '按有工作记录的项目分组，每组以项目名为小标题，组内独立编号。按提交来源和补充说明归属工作，仅在输入明确说明属于同一项目时合并仓库。'),
  scenario('qa', '测试与缺陷回归', '按功能或缺陷编号，逐项写明测试范围、观察到的问题、处理动作和已知复测结果。区分待复测、仍可复现与已验证修复。'),
  scenario('ops', '发版与运维', '按服务或环境编号，说明实际执行的构建、配置、部署、监控或故障排查工作。区分准备发布、已部署与已验证，保留输入中的版本和环境。'),
  scenario('coordination', '需求与项目协作', '结合补充工作，按需求或议题编号，写明评审、协调、文档和已确认的决定或待办。仅在资料明确时列出负责人、阻塞项和交付日期。'),
];

const storageKey = 'gitinsight:daily-report-prompt';
const defaultId = builtInTemplates[0].id;

interface PromptPreferences {
  style: ReportPromptStyle;
  selectedId: string;
  templates: PromptTemplate[];
}

function readPreferences(): PromptPreferences {
  const defaults: PromptPreferences = { style: 'standard', selectedId: defaultId, templates: [] };
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) || '{}');
    const style = ['concise', 'standard', 'detailed', 'custom'].includes(saved.style) ? saved.style : defaults.style;
    if (Array.isArray(saved.templates)) {
      const templates = saved.templates.filter((item: PromptTemplate) =>
        item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.prompt === 'string');
      const selectedId = [...templates, ...builtInTemplates].some(item => item.id === saved.selectedId) ? saved.selectedId : defaultId;
      return { style, selectedId, templates };
    }
    if (typeof saved.prompt === 'string' && saved.prompt !== DEFAULT_CUSTOM_REPORT_PROMPT) {
      const previous = { id: 'previous', name: '我的自定义提示词', prompt: saved.prompt };
      return { style, selectedId: previous.id, templates: [previous] };
    }
    return { ...defaults, style };
  } catch {
    return defaults;
  }
}

export function useReportPrompts() {
  const preferences = ref(readPreferences());
  const myTemplates = computed(() => preferences.value.templates);
  const templates = computed(() => [...myTemplates.value, ...builtInTemplates]);
  const selectedTemplate = computed(() => templates.value.find(item => item.id === preferences.value.selectedId)!);

  function persist(changes: Partial<PromptPreferences>) {
    const next = { ...preferences.value, ...changes };
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      ElMessage.error('提示词保存失败，请检查本机存储空间后重试');
      return false;
    }
    preferences.value = next;
    return true;
  }

  const reportPromptStyle = computed({
    get: () => preferences.value.style,
    set: (style: ReportPromptStyle) => { persist({ style }); },
  });

  function selectTemplate(id: string) {
    return templates.value.some(item => item.id === id) && persist({ selectedId: id, style: 'custom' });
  }

  function saveTemplate(id: string | undefined, name: string, prompt: string) {
    name = name.trim();
    prompt = prompt.trim();
    if (!name || !prompt) {
      ElMessage.warning('请填写模板名称和提示词');
      return;
    }
    if (templates.value.some(item => item.name === name && item.id !== id)) {
      ElMessage.warning('已有同名模板，请换一个名称');
      return;
    }
    const item = { id: id ?? crypto.randomUUID(), name, prompt };
    const next = id ? myTemplates.value.map(t => t.id === id ? item : t) : [...myTemplates.value, item];
    if (persist({ templates: next })) return item.id;
  }

  function deleteTemplate(id: string) {
    return persist({
      templates: myTemplates.value.filter(item => item.id !== id),
      selectedId: preferences.value.selectedId === id ? defaultId : preferences.value.selectedId,
    });
  }

  return { templates, myTemplates, selectedTemplate, reportPromptStyle, selectTemplate, saveTemplate, deleteTemplate };
}
