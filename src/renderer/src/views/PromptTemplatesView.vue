<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus } from 'lucide-vue-next';
import PageHeader from '@/components/common/PageHeader.vue';
import { builtInTemplates, useReportPrompts, type PromptTemplate } from '@/composables/useReportPrompts';

const emit = defineEmits<{ (e: 'navigate', value: string): void }>();
const { templates, myTemplates, selectedTemplate, selectTemplate, saveTemplate, deleteTemplate } = useReportPrompts();
const previewId = ref(selectedTemplate.value.id);
const preview = computed(() => templates.value.find(item => item.id === previewId.value) ?? selectedTemplate.value);
const isPersonal = computed(() => myTemplates.value.some(item => item.id === preview.value.id));
const groups = computed(() => [
  { name: '我的模板', items: myTemplates.value },
  { name: '内置模板', items: builtInTemplates },
]);
const dialogOpen = ref(false);
const draft = ref({ id: undefined as string | undefined, name: '', prompt: '' });

function openEditor(source?: PromptTemplate, copy = false) {
  draft.value = {
    id: copy ? undefined : source?.id,
    name: copy ? `${source?.name}（副本）` : source?.name ?? '',
    prompt: source?.prompt ?? '',
  };
  dialogOpen.value = true;
}

function save() {
  const id = saveTemplate(draft.value.id, draft.value.name, draft.value.prompt);
  if (!id) return;
  previewId.value = id;
  dialogOpen.value = false;
  ElMessage.success('模板已保存');
}

async function remove() {
  const { id, name } = preview.value;
  try {
    await ElMessageBox.confirm(`确定删除「${name}」？`, '删除模板', {
      confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning',
    });
  } catch { return; }
  if (deleteTemplate(id)) previewId.value = selectedTemplate.value.id;
}

function useForReport() {
  if (selectTemplate(preview.value.id)) emit('navigate', 'generate');
}
</script>

<template>
  <div class="view-stack">
    <PageHeader title="自定义提示词" subtitle="在本机保存日报模板，写日报时可跨项目选用。">
      <template #actions>
        <el-button type="primary" :icon="Plus" @click="openEditor()">新建模板</el-button>
      </template>
    </PageHeader>
    <div class="template-layout">
      <section class="surface-card template-list" aria-label="提示词模板列表">
        <div v-for="group in groups" :key="group.name">
          <h3>{{ group.name }}</h3>
          <p v-if="!group.items.length" class="muted-text">暂无个人模板</p>
          <button v-for="item in group.items" :key="item.id" class="template-option" type="button"
            :aria-pressed="preview.id === item.id" @click="previewId = item.id">{{ item.name }}</button>
        </div>
      </section>
      <section class="surface-card template-detail" aria-label="提示词详情">
        <div class="panel-head">
          <h2>{{ preview.name }}</h2>
          <el-button type="primary" :disabled="!preview.prompt.trim()" @click="useForReport">用于写日报</el-button>
        </div>
        <div class="template-actions">
          <el-button v-if="isPersonal" plain @click="openEditor(preview)">编辑模板</el-button>
          <el-button plain @click="openEditor(preview, true)">另存为我的模板</el-button>
          <el-button v-if="isPersonal" type="danger" link @click="remove">删除模板</el-button>
        </div>
        <div class="template-content">{{ preview.prompt || '请编辑模板，填写提示词。' }}</div>
      </section>
    </div>
    <el-dialog v-model="dialogOpen" :title="draft.id ? '编辑模板' : '新建模板'" width="min(640px, 92vw)"
      append-to-body :close-on-click-modal="false">
      <div class="view-stack">
        <div class="field">
          <label for="prompt-template-name">模板名称</label>
          <el-input id="prompt-template-name" v-model="draft.name" placeholder="例如：客户项目联调日报" />
        </div>
        <div class="field">
          <label for="prompt-template-body">提示词内容</label>
          <el-input id="prompt-template-body" v-model="draft.prompt" type="textarea" :rows="10" placeholder="填写日报内容、分组和输出格式要求" />
          <small class="field-hint">发布到飞书时，会优先提取「今日工作内容」下的正文。</small>
        </div>
      </div>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" @click="save">保存模板</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.template-layout { display: grid; grid-template-columns: minmax(200px, 260px) minmax(0, 1fr); gap: 16px; align-items: start; }
.template-list { display: grid; gap: 24px; }
.template-list h3 { margin-bottom: 8px; }
.template-option { width: 100%; padding: 9px 12px; border: 0; border-radius: 8px; background: transparent; color: var(--c-text); text-align: left; font: inherit; cursor: pointer; overflow-wrap: anywhere; }
.template-option:hover, .template-option[aria-pressed="true"] { background: var(--el-fill-color-light); }
.template-option[aria-pressed="true"] { color: var(--c-text); box-shadow: inset 3px 0 var(--el-color-primary); font-weight: 650; }
.template-detail .panel-head, .template-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.template-detail h2 { margin: 0; font-size: 20px; overflow-wrap: anywhere; }
.template-actions .el-button { margin: 0; }
.template-content { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--el-border-color); line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 760px) { .template-layout { grid-template-columns: minmax(0, 1fr); } }
</style>
