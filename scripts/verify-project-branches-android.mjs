import assert from 'node:assert/strict';

const project = '仓储管理系统-移动客户端-长项目名称单行显示验证';
const branch = 'feature/warehouse-mobile-client-with-a-very-long-branch-name';
const trigger = name => `切换分支 · ${name}`;
const rect = node => [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));

export async function verifyProjectBranches({ adb, nodes, find, tap, screenshot, restart }, scale) {
  const chooseProject = async name => { await tap('选择项目'); await find('未归属项目'); await tap(name); };
  for (const mode of ['dark', 'light']) {
    await restart();
    if (mode === 'light') await tap('明亮');
    const capture = state => screenshot(`branch-${mode}-${scale}-${state}`);
    await tap(trigger('main'));
    assert.equal((await find('worktree')).enabled, 'false');
    await capture('short-list');
    await tap(branch);
    const shortProject = rect(await find('选择项目')), longRef = rect(await find(trigger(branch)));
    if (scale === 1) assert.ok(longRef[2] - longRef[0] > shortProject[2] - shortProject[0]);
    await capture('long-branch');
    await chooseProject(project);
    const left = rect(await find('选择项目')), right = rect(await find(trigger(branch)));
    // Fallback fonts can have different ascents. The controls share a row center at every font scale.
    assert.ok(Math.abs((left[1] + left[3]) - (right[1] + right[3])) <= 2, JSON.stringify({ left, right }));
    assert.ok(left[2] < right[0]);
    assert.ok(Math.abs(left[2] - left[0] - (right[2] - right[0])) <= 2, JSON.stringify({ left, right }));
    await capture('both-long');
    await tap(trigger(branch));
    await find('worktree');
    await capture('list');
    const last = 'topic/change-20';
    for (let attempt = 0; attempt < 8; attempt++) {
      const tree = await nodes();
      if (tree.some(node => node['content-desc'] === last)) break;
      const scroll = rect(tree.find(node => node.scrollable === 'true'));
      const x = String(Math.round((scroll[0] + scroll[2]) / 2));
      await adb('shell', 'input', '-d', '0', 'swipe', x, String(scroll[3] - 30), x, String(scroll[1] + 30), '400');
    }
    await tap(last);
    await tap(trigger(last));
    await tap('main');
    const short = rect(await find(trigger('main')));
    const wide = rect(await find('选择项目'));
    assert.ok(wide[2] - wide[0] > short[2] - short[0]);
    await capture('switched');
    await chooseProject('Projects');
    await find('保留这条尚未发送的消息');
    assert.ok(!(await nodes()).some(node => node['content-desc'].startsWith('切换分支 · ')));
    console.log(`PASS branch selection, equal widths, scrolling and plain folders: ${mode}, ${scale}`);
  }
}
