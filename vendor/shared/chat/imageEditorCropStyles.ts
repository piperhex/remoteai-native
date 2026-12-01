export const imageEditorCropStyles = String.raw`
#crop-overlay { position: absolute; z-index: 2; pointer-events: none; }
.crop-shade { position: absolute; background: #0008; }
#crop-selection { position: absolute; border: 1px solid #fff; pointer-events: auto; touch-action: none;
  background: linear-gradient(to right, transparent 33.1%, #fff6 33.3%, transparent 33.5%,
    transparent 66.4%, #fff6 66.6%, transparent 66.8%),
    linear-gradient(to bottom, transparent 33.1%, #fff6 33.3%, transparent 33.5%,
    transparent 66.4%, #fff6 66.6%, transparent 66.8%); }
#crop-move { position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0;
  padding: 0; border-radius: 0; cursor: move; touch-action: none; }
button.crop-handle { position: absolute; width: 44px; height: 44px; min-height: 44px;
  padding: 0; border-radius: 0; touch-action: none; transform: translate(-50%, -50%); }
.crop-handle i { width: 20px; height: 20px; border: solid #fff; border-width: 0;
  filter: drop-shadow(0 1px 2px #0008); pointer-events: none; }
[data-crop-handle="nw"] { left: 0; top: 0; cursor: nwse-resize; }
[data-crop-handle="ne"] { left: 100%; top: 0; cursor: nesw-resize; }
[data-crop-handle="sw"] { left: 0; top: 100%; cursor: nesw-resize; }
[data-crop-handle="se"] { left: 100%; top: 100%; cursor: nwse-resize; }
[data-crop-handle="n"] { left: 50%; top: 0; cursor: ns-resize; }
[data-crop-handle="s"] { left: 50%; top: 100%; cursor: ns-resize; }
[data-crop-handle="w"] { left: 0; top: 50%; cursor: ew-resize; }
[data-crop-handle="e"] { left: 100%; top: 50%; cursor: ew-resize; }
[data-crop-handle="nw"] i { border-width: 3px 0 0 3px; transform: translate(8px, 8px); }
[data-crop-handle="ne"] i { border-width: 3px 3px 0 0; transform: translate(-8px, 8px); }
[data-crop-handle="sw"] i { border-width: 0 0 3px 3px; transform: translate(8px, -8px); }
[data-crop-handle="se"] i { border-width: 0 3px 3px 0; transform: translate(-8px, -8px); }
[data-crop-handle="n"] i, [data-crop-handle="s"] i { height: 3px; background: #fff; }
[data-crop-handle="w"] i, [data-crop-handle="e"] i { width: 3px; background: #fff; }
#crop-apply { position: absolute; z-index: 3; width: 44px; height: 44px; padding: 0;
  transform: translateX(-50%); border-radius: 50%; background: var(--panel);
  color: var(--selected-ink, var(--green)); box-shadow: 0 2px 8px #0002; }
body[data-cropping] #canvas { border-radius: 0; }
body[data-cropping] #crop { color: var(--selected-ink, var(--green)); }
body[data-cropping] .text-annotation { pointer-events: none !important; }
`;
