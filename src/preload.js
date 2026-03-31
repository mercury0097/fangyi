const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resumeApi', {
  pickDocx: () => ipcRenderer.invoke('resume:pickDocx'),
  openDocx: (filePath) => ipcRenderer.invoke('resume:openDocx', filePath),
  translate: (docId, segments, options) => ipcRenderer.invoke('resume:translate', docId, segments, options),
  cancelTranslate: (docId) => ipcRenderer.invoke('resume:cancelTranslate', docId),
  previewDocx: (docId, translatedSegments) => ipcRenderer.invoke('resume:previewDocx', docId, translatedSegments),
  exportDocx: (docId, translatedSegments, outputDir) =>
    ipcRenderer.invoke('resume:export', docId, translatedSegments, outputDir),
  onTranslateProgress: (listener) => {
    const wrapped = (_event, payload) => listener(payload);
    ipcRenderer.on('resume:translate-progress', wrapped);
    return () => ipcRenderer.removeListener('resume:translate-progress', wrapped);
  },
  onTranslateCancelled: (listener) => {
    const wrapped = (_event, payload) => listener(payload);
    ipcRenderer.on('resume:translate-cancelled', wrapped);
    return () => ipcRenderer.removeListener('resume:translate-cancelled', wrapped);
  }
});
