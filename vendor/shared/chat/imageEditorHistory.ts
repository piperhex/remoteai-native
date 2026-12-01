// Text edits are history entries so undo restores both the content and its position.
export const imageEditorHistory = String.raw`
function activeStrokes() {
  const active = [];
  for (const stroke of strokes) {
    if (stroke.tool === 'reset') { active.length = 0; continue; }
    if (stroke.tool === 'crop') continue;
    if (stroke.tool !== 'text-change') { active.push(stroke); continue; }
    const index = active.findIndex(item => item.id === stroke.value.id);
    if (index >= 0) active[index] = stroke.value;
  }
  return active.filter(stroke => stroke.tool !== 'text' || stroke.text);
}
function recordText(stroke, original) {
  if (!original && !stroke.text) return;
  if (original && stroke.text === original.text
    && stroke.points[0].x === original.points[0].x && stroke.points[0].y === original.points[0].y) return;
  strokes.push(original ? { tool: 'text-change', value: stroke } : stroke);
  undone.length = 0;
}
`;
