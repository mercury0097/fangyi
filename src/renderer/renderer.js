const state = {
  docId: null,
  filePath: '',
  segments: [],
  translated: [],
  model: 'qwen-plus',
  isTranslating: false,
  translationStartedAt: 0,
  statusTone: 'idle',
  previewMode: 'idle',
  previewDirty: false,
  isPreviewLoading: false,
  translateTaskId: null
};

const fileInput = document.getElementById('fileInput');
const pickFileBtn = document.getElementById('pickFileBtn');
const translateBtn = document.getElementById('translateBtn');
const previewBtn = document.getElementById('previewBtn');
const exportBtn = document.getElementById('exportBtn');
const statusText = document.getElementById('statusText');
const statusBadge = document.getElementById('statusBadge');
const filePathLabel = document.getElementById('filePath');
const segmentCountLabel = document.getElementById('segmentCount');
const modelNameLabel = document.getElementById('modelName');
const segmentBody = document.getElementById('segmentBody');
const editorPanel = document.querySelector('.editorPanel');
const emptyStateTitle = document.getElementById('emptyStateTitle');
const emptyStateBody = document.getElementById('emptyStateBody');
const progressOverlay = document.getElementById('progressOverlay');
const progressSubtitle = document.getElementById('progressSubtitle');
const progressBar = document.getElementById('progressBar');
const progressPercent = document.getElementById('progressPercent');
const progressMeta = document.getElementById('progressMeta');
const progressEta = document.getElementById('progressEta');
const cancelTranslateBtn = document.getElementById('cancelTranslateBtn');
const previewOverlay = document.getElementById('previewOverlay');
const previewPages = document.getElementById('previewPages');
const previewMeasure = document.getElementById('previewMeasure');
const previewStatus = document.getElementById('previewStatus');
const refreshPreviewBtn = document.getElementById('refreshPreviewBtn');
const closePreviewBtn = document.getElementById('closePreviewBtn');

const boundNodes = {
  fileName: [...document.querySelectorAll('[data-bind="file-name"]')],
  segmentCount: [...document.querySelectorAll('[data-bind="segment-count"]')],
  modelName: [...document.querySelectorAll('[data-bind="model-name"]')],
  translatedCount: [...document.querySelectorAll('[data-bind="translated-count"]')]
};

function fileNameFromPath(filePath) {
  if (!filePath) {
    return '尚未载入文档';
  }
  return filePath.split(/[\\/]/).pop() || filePath;
}

function updateBoundText(nodes, text) {
  for (const node of nodes) {
    node.textContent = text;
  }
}

function syncShellSummary() {
  const fileName = fileNameFromPath(state.filePath);
  const segmentCount = String(state.segments.length);
  const translatedCount = `${state.translated.length} 行`;

  updateBoundText(boundNodes.fileName, fileName);
  updateBoundText(boundNodes.segmentCount, segmentCount);
  updateBoundText(boundNodes.modelName, state.model);
  updateBoundText(boundNodes.translatedCount, translatedCount);

  filePathLabel.textContent = state.filePath || '先上传一个 DOCX 文件。';
  segmentCountLabel.textContent = segmentCount;
  modelNameLabel.textContent = state.model;
}

function setStatus(text, tone = 'idle') {
  state.statusTone = tone;
  statusText.textContent = text;
  statusBadge.dataset.tone = tone;
  statusBadge.textContent = {
    idle: '空闲',
    loaded: '就绪',
    working: '进行中',
    success: '完成',
    error: '错误'
  }[tone] || '空闲';
}

function setBusy(isBusy) {
  pickFileBtn.disabled = isBusy;
  translateBtn.disabled = isBusy || !state.docId;
  previewBtn.disabled = isBusy || state.translated.length === 0;
  exportBtn.disabled = isBusy || state.translated.length === 0;
  cancelTranslateBtn.disabled = !state.isTranslating;
  refreshPreviewBtn.disabled = isBusy || state.translated.length === 0;
}

function setProgressVisible(visible) {
  progressOverlay.classList.toggle('hidden', !visible);
  progressOverlay.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

function setPreviewVisible(visible) {
  previewOverlay.classList.toggle('hidden', !visible);
  previewOverlay.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

function setPreviewStatus(text, tone = 'idle') {
  previewStatus.textContent = text;
  previewStatus.dataset.tone = tone;
}

function refreshEmptyState() {
  const hasRows = state.translated.length > 0;
  editorPanel.classList.toggle('hasRows', hasRows);

  if (!state.docId) {
    emptyStateTitle.textContent = '先上传一个 DOCX 文件';
    emptyStateBody.textContent = '在文件载入前，编辑区保持为空。翻译完成后，每个分段都会出现在这里供你手动润色。';
    return;
  }

  if (hasRows) {
    return;
  }

  emptyStateTitle.textContent = '开始翻译后这里会出现内容';
  emptyStateBody.textContent = `当前检测到 ${state.segments.length} 个分段。开始翻译后，你可以在导出前逐行检查生成的英文内容。`;
}

function formatEta(ms) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '正在估算剩余时间...';
  }

  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes > 0) {
    return `预计剩余 ${minutes} 分 ${String(seconds).padStart(2, '0')} 秒`;
  }

  return `预计剩余 ${seconds} 秒`;
}

function updateProgress(payload) {
  const percent = Number.isFinite(payload?.percent) ? payload.percent : 0;
  const current = Number.isFinite(payload?.current) ? payload.current : 0;
  const total = Number.isFinite(payload?.total) ? payload.total : 0;
  const part = Number.isFinite(payload?.part) ? payload.part : null;
  const partTotal = Number.isFinite(payload?.partTotal) ? payload.partTotal : null;
  const preview = payload?.sourcePreview ? `\n${payload.sourcePreview}` : '';

  progressBar.style.width = `${Math.max(4, percent)}%`;
  progressPercent.textContent = `${Math.max(0, percent)}%`;
  progressMeta.textContent = `${current} / ${total} 段`;

  if (state.translationStartedAt && current > 0 && total > 0) {
    const elapsed = Date.now() - state.translationStartedAt;
    const avgPerSegment = elapsed / current;
    progressEta.textContent = formatEta(avgPerSegment * (total - current));
  } else {
    progressEta.textContent = '正在估算剩余时间...';
  }

  if (payload?.stage === 'part_start' && part && partTotal) {
    progressSubtitle.textContent = `正在翻译第 ${current + 1} / ${total} 段 · 分片 ${part}/${partTotal}${preview}`;
    return;
  }

  if (payload?.stage === 'segment_done') {
    progressSubtitle.textContent = `已完成第 ${current} / ${total} 段${preview}`;
    return;
  }

  progressSubtitle.textContent = `正在准备第 ${current + 1} / ${total} 段${preview}`;
}

function createPreviewPage(pageIndex) {
  const page = document.createElement('section');
  page.className = 'previewPage';

  const paper = document.createElement('article');
  paper.className = 'previewPaper';

  const header = document.createElement('div');
  header.className = 'previewPageHeader';
  header.textContent = '类 Word 预览';

  const body = document.createElement('div');
  body.className = 'previewPageBody';

  const footer = document.createElement('div');
  footer.className = 'previewPageFooter';
  footer.innerHTML = `<span>${state.filePath ? fileNameFromPath(state.filePath) : '简历预览'}</span><span>第 ${pageIndex} 页</span>`;

  paper.appendChild(header);
  paper.appendChild(body);
  paper.appendChild(footer);
  page.appendChild(paper);

  return { page, body };
}

function createRenderedPreviewPage(pageIndex, imageUrl) {
  const page = document.createElement('section');
  page.className = 'previewPage previewPageRendered';

  const paper = document.createElement('article');
  paper.className = 'previewPaper previewPaperRendered';

  const header = document.createElement('div');
  header.className = 'previewPageHeader';
  header.textContent = '真实 DOCX 导出预览';

  const frame = document.createElement('div');
  frame.className = 'previewImageFrame';

  const image = document.createElement('img');
  image.className = 'previewImage';
  image.alt = `预览第 ${pageIndex} 页`;
  image.src = imageUrl;
  frame.appendChild(image);

  const footer = document.createElement('div');
  footer.className = 'previewPageFooter';
  footer.innerHTML = `<span>${state.filePath ? fileNameFromPath(state.filePath) : '简历预览'}</span><span>第 ${pageIndex} 页</span>`;

  paper.appendChild(header);
  paper.appendChild(frame);
  paper.appendChild(footer);
  page.appendChild(paper);

  return page;
}

function isSectionHeading(text) {
  return /^(Education|Internship Experience|Project Experience|Awards|Skills|Profile|Basic Information|Personal Advantages|Strengths)$/i.test(text)
    || /^[A-Z][A-Z\s]{3,}$/.test(text);
}

function isMetaLine(text) {
  return /^(Name|Phone|Email|English|Political Status|Age)\s*:/i.test(text)
    || (text.length <= 90 && text.includes(':'));
}

function isBulletLike(text) {
  return /^[-•]/.test(text)
    || /^(Responsibilities|Results|Tech Stack)\s*:/i.test(text)
    || /^Participated|^Completed|^Designed|^Developed|^Supported|^Assisted|^Integrated|^Led|^Worked/i.test(text);
}

function normalizeBullet(text) {
  return text.replace(/^[-•]\s*/, '');
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildPreviewBlocks(rows) {
  const blocks = [];

  for (let index = 0; index < rows.length; index += 1) {
    const text = (rows[index].translated || rows[index].source || '').trim();
    if (!text) {
      continue;
    }

    if (index === 0) {
      blocks.push({ type: 'title', text });
      continue;
    }

    if (isSectionHeading(text)) {
      blocks.push({ type: 'section', text });
      continue;
    }

    if (isMetaLine(text)) {
      blocks.push({ type: 'meta', text });
      continue;
    }

    if (isBulletLike(text)) {
      blocks.push({ type: 'bullet', text: normalizeBullet(text) });
      continue;
    }

    if (text.length <= 80) {
      blocks.push({ type: 'compact', text });
      continue;
    }

    blocks.push({ type: 'body', text });
  }

  return blocks;
}

function buildPreviewNode(block) {
  const element = document.createElement('p');
  element.className = `previewBlock previewBlock${capitalize(block.type)}`;
  element.textContent = block.text;
  return element;
}

function renderResumePreview(rows) {
  const blocks = buildPreviewBlocks(rows);
  previewPages.innerHTML = '';
  previewMeasure.innerHTML = '';

  if (blocks.length === 0) {
    return;
  }

  let measurePage = createPreviewPage(1);
  previewMeasure.appendChild(measurePage.page);

  let livePage = createPreviewPage(1);
  let pageIndex = 1;
  previewPages.appendChild(livePage.page);

  for (const block of blocks) {
    const previewNode = buildPreviewNode(block);
    const measureNode = previewNode.cloneNode(true);
    measurePage.body.appendChild(measureNode);

    if (measurePage.body.scrollHeight > measurePage.body.clientHeight && measurePage.body.childNodes.length > 1) {
      measurePage.body.removeChild(measureNode);
      pageIndex += 1;
      measurePage = createPreviewPage(pageIndex);
      previewMeasure.innerHTML = '';
      previewMeasure.appendChild(measurePage.page);
      livePage = createPreviewPage(pageIndex);
      previewPages.appendChild(livePage.page);
      const nextMeasureNode = buildPreviewNode(block);
      measurePage.body.appendChild(nextMeasureNode);
      livePage.body.appendChild(buildPreviewNode(block));
      continue;
    }

    livePage.body.appendChild(previewNode);
  }
}

function renderImagePreview(pageImages) {
  previewPages.innerHTML = '';
  previewMeasure.innerHTML = '';

  for (const [index, imageUrl] of pageImages.entries()) {
    previewPages.appendChild(createRenderedPreviewPage(index + 1, imageUrl));
  }
}

function handlePreviewContentChanged() {
  state.previewDirty = true;

  if (previewOverlay.classList.contains('hidden')) {
    return;
  }

  if (state.previewMode === 'rendered') {
    setPreviewStatus('译文已修改，点击“刷新预览”重新生成真实页面。', 'idle');
    return;
  }

  renderResumePreview(state.translated);
  setPreviewStatus('当前显示模拟预览；如果服务端具备渲染依赖，可点击“刷新预览”生成真实页面。', 'warning');
}

function autoResizeTextarea(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.max(74, textarea.scrollHeight)}px`;
}

function renderSegments(rows) {
  segmentBody.innerHTML = '';

  for (const [index, row] of rows.entries()) {
    if (!Object.prototype.hasOwnProperty.call(row, 'originalTranslated')) {
      row.originalTranslated = row.translated || '';
    }

    const tr = document.createElement('tr');

    const indexTd = document.createElement('td');
    indexTd.className = 'indexCell';
    const badge = document.createElement('span');
    badge.className = 'rowBadge';
    badge.textContent = String(index + 1).padStart(2, '0');
    indexTd.appendChild(badge);

    const sourceTd = document.createElement('td');
    sourceTd.className = 'sourceCell';
    const sourceCopy = document.createElement('div');
    sourceCopy.className = 'sourceCopy';
    sourceCopy.textContent = row.source;
    sourceTd.appendChild(sourceCopy);

    const targetTd = document.createElement('td');
    targetTd.className = 'targetCell';
    const input = document.createElement('textarea');
    input.className = 'targetInput';
    input.value = row.translated || '';
    input.addEventListener('focus', () => {
      tr.classList.add('is-focused');
    });
    input.addEventListener('blur', () => {
      tr.classList.remove('is-focused');
    });
    input.addEventListener('input', () => {
      row.translated = input.value;
      tr.classList.toggle('is-edited', input.value !== row.originalTranslated);
      autoResizeTextarea(input);
      syncShellSummary();
      handlePreviewContentChanged();
    });
    targetTd.appendChild(input);

    tr.appendChild(indexTd);
    tr.appendChild(sourceTd);
    tr.appendChild(targetTd);
    segmentBody.appendChild(tr);

    autoResizeTextarea(input);
    tr.classList.toggle('is-edited', input.value !== row.originalTranslated);
  }

  refreshEmptyState();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const payload = await response.json();
      if (payload && payload.error) {
        message = payload.error;
      }
    } catch (_error) {
      // Ignore JSON parse failures and keep fallback message.
    }
    throw new Error(message);
  }
  return response.json();
}

async function openDocx(file) {
  const formData = new FormData();
  formData.append('file', file);
  return requestJson('/api/docx/open', {
    method: 'POST',
    body: formData
  });
}

async function startTranslate(docId, segments, options) {
  return requestJson('/api/translate-tasks', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ docId, segments, options })
  });
}

async function pollTranslateTask(taskId) {
  for (;;) {
    const payload = await requestJson(`/api/translate-tasks/${taskId}`);
    if (payload.progress) {
      updateProgress(payload.progress);
    }

    if (payload.status === 'completed') {
      return payload.result;
    }

    if (payload.status === 'cancelled') {
      throw new Error('Translation cancelled');
    }

    if (payload.status === 'failed') {
      throw new Error(payload.error || 'Translation failed');
    }

    await sleep(700);
  }
}

async function cancelTranslateTask(taskId) {
  return requestJson(`/api/translate-tasks/${taskId}/cancel`, {
    method: 'POST'
  });
}

async function previewDocx(docId, translatedSegments) {
  return requestJson('/api/preview', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ docId, translatedSegments })
  });
}

function parseDownloadName(response) {
  const header = response.headers.get('content-disposition') || '';
  const match = header.match(/filename="?([^"]+)"?/i);
  if (!match || !match[1]) {
    return 'translated_resume_en.docx';
  }
  return decodeURIComponent(match[1]);
}

async function exportDocx(docId, translatedSegments) {
  const response = await fetch('/api/export', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ docId, translatedSegments })
  });

  if (!response.ok) {
    let message = `Export failed (${response.status})`;
    try {
      const payload = await response.json();
      if (payload && payload.error) {
        message = payload.error;
      }
    } catch (_error) {
      // Keep fallback message.
    }
    throw new Error(message);
  }

  return {
    blob: await response.blob(),
    fileName: parseDownloadName(response)
  };
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function openRenderedPreview() {
  if (!state.docId || state.translated.length === 0) {
    return;
  }

  setPreviewVisible(true);
  state.isPreviewLoading = true;
  setBusy(true);
  setPreviewStatus('正在生成真实导出预览，这一步会临时导出 DOCX 并渲染页面。', 'working');
  previewPages.innerHTML = '';
  previewMeasure.innerHTML = '';

  try {
    const preview = await previewDocx(state.docId, state.translated);
    state.previewDirty = false;

    if (preview.available && Array.isArray(preview.pageImages) && preview.pageImages.length > 0) {
      state.previewMode = 'rendered';
      renderImagePreview(preview.pageImages);
      setPreviewStatus('当前显示真实 DOCX 导出渲染结果，可直接检查分页、间距和溢出。', 'success');
      return;
    }

    state.previewMode = 'fallback';
    renderResumePreview(state.translated);
    const missing = Array.isArray(preview.missing) && preview.missing.length > 0
      ? `缺少 ${preview.missing.join('、')}`
      : '缺少渲染依赖';
    setPreviewStatus(`${missing}，当前显示模拟预览。最终版式仍需在 Word 或 PDF 中复核。`, 'warning');
  } catch (error) {
    state.previewMode = 'fallback';
    renderResumePreview(state.translated);
    setPreviewStatus(`真实预览生成失败：${error.message}。当前显示模拟预览。`, 'warning');
  } finally {
    state.isPreviewLoading = false;
    setBusy(false);
  }
}

pickFileBtn.addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async () => {
  const [file] = fileInput.files || [];
  if (!file) {
    return;
  }

  try {
    setBusy(true);
    setStatus('正在上传并解析文件...', 'working');
    const payload = await openDocx(file);
    state.docId = payload.docId;
    state.filePath = payload.filePath;
    state.segments = payload.segments;
    state.translated = [];
    state.model = payload.model || state.model;
    state.translationStartedAt = 0;
    state.isTranslating = false;
    state.translateTaskId = null;
    state.previewMode = 'idle';
    state.previewDirty = false;

    progressBar.style.width = '0%';
    progressPercent.textContent = '0%';
    progressMeta.textContent = '0 / 0 段';
    progressSubtitle.textContent = '正在准备翻译...';
    progressEta.textContent = '正在估算剩余时间...';

    previewPages.innerHTML = '';
    previewMeasure.innerHTML = '';
    setPreviewStatus('点击“预览简历”后生成真实导出预览。', 'idle');
    renderSegments([]);
    syncShellSummary();
    setStatus(`已载入 ${payload.segmentCount} 个分段，可以开始翻译。`, 'loaded');
  } catch (error) {
    setStatus(`错误：${error.message}`, 'error');
    alert(`打开失败：${error.message}`);
  } finally {
    fileInput.value = '';
    setBusy(false);
    refreshEmptyState();
  }
});

translateBtn.addEventListener('click', async () => {
  try {
    state.isTranslating = true;
    state.translationStartedAt = Date.now();
    setBusy(true);
    setStatus('正在翻译文档...', 'working');
    setProgressVisible(true);
    updateProgress({
      stage: 'segment_start',
      current: 0,
      total: state.segments.length,
      percent: 0
    });

    const { taskId } = await startTranslate(state.docId, state.segments, {
      model: state.model
    });
    state.translateTaskId = taskId;

    const translated = await pollTranslateTask(taskId);
    state.translated = translated;
    state.previewMode = 'idle';
    state.previewDirty = true;
    renderSegments(translated);
    syncShellSummary();
    setPreviewStatus('译文已生成，点击“预览简历”执行一次真实导出渲染。', 'idle');
    setStatus('翻译完成。请检查英文内容后再导出。', 'success');
  } catch (error) {
    if (error && error.message === 'Translation cancelled') {
      setStatus('翻译已取消，你可以重新开始。', state.docId ? 'loaded' : 'idle');
      return;
    }
    setStatus(`错误：${error.message}`, 'error');
    alert(`翻译失败：${error.message}`);
  } finally {
    state.translateTaskId = null;
    state.isTranslating = false;
    setProgressVisible(false);
    setBusy(false);
    refreshEmptyState();
  }
});

cancelTranslateBtn.addEventListener('click', async () => {
  if (!state.translateTaskId || !state.isTranslating) {
    return;
  }

  cancelTranslateBtn.disabled = true;
  progressSubtitle.textContent = '正在停止翻译...';
  progressEta.textContent = '正在取消当前请求...';

  try {
    await cancelTranslateTask(state.translateTaskId);
  } catch (error) {
    setStatus(`错误：${error.message}`, 'error');
    alert(`取消失败：${error.message}`);
  }
});

previewBtn.addEventListener('click', async () => {
  await openRenderedPreview();
});

refreshPreviewBtn.addEventListener('click', async () => {
  await openRenderedPreview();
});

closePreviewBtn.addEventListener('click', () => {
  setPreviewVisible(false);
});

exportBtn.addEventListener('click', async () => {
  try {
    if (!state.docId || state.translated.length === 0) {
      alert('当前没有可导出的翻译内容。');
      return;
    }

    setBusy(true);
    setStatus('正在导出翻译后的 DOCX...', 'working');

    const result = await exportDocx(state.docId, state.translated);
    downloadBlob(result.blob, result.fileName);
    setStatus(`导出完成：${result.fileName}`, 'success');
  } catch (error) {
    setStatus(`错误：${error.message}`, 'error');
    alert(`导出失败：${error.message}`);
  } finally {
    setBusy(false);
  }
});

syncShellSummary();
refreshEmptyState();
setBusy(false);
setStatus('就绪', 'idle');
setPreviewStatus('点击“预览简历”后生成真实导出预览。', 'idle');
