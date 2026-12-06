const frame = document.querySelector('.workbench-frame');
const focusWorkbench = () => frame.contentWindow?.focus();
frame.addEventListener('load', focusWorkbench);
if (frame.contentDocument?.readyState === 'complete') focusWorkbench();
