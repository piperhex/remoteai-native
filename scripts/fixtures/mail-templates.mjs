import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const embedded = name => 'data:image/png;base64,' + readFileSync(new URL('./mail-art/' + name, import.meta.url))
  .toString('base64');

export function templateLetters(image = embedded) {
  const banner = '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' +
    '<tr><td bgcolor="#172e40" style="padding:16px 20px"><a href="https://example.test/guide">' +
    '<img width="177" height="44" alt="Northline" src="' + image('banner.png') + '"></a></td></tr>' +
    '<tr><td style="padding:18px 20px;color:#233645;font-size:15px;line-height:1.6">' +
    '<b>山径观测站开放日</b><p>周六上午九点，讲解员将在北侧入口集合。</p></td></tr></table>';
  const card = '<table width="100%" bgcolor="#efefef" cellspacing="0" cellpadding="0">' +
    '<tr><td align="center" style="padding:14px"><table width="560" bgcolor="#ffffff" cellspacing="0" cellpadding="0">' +
    '<tr><td width="560" style="border-top:4px solid #167552;padding:16px 19px;font-size:14px;line-height:1.6;color:#28332e">' +
    '<img width="42" height="42" alt="工作坊标志" src="' + image('mark.png') + '">' +
    '<p><strong>纸艺工作坊</strong></p><p>你的座位已保留，请在开始前十分钟到场。</p></td></tr></table>' +
    '<p style="font-size:13px;color:#47564c">入场凭证</p>' +
    '<img width="86" height="86" alt="入场二维码" src="' + image('code.png') + '"></td></tr></table>';
  return { banner, card, notice: stationNotice(image) };
}

function stationNotice(image) {
  const rules = JSON.stringify([
    { class: 'stack', maxWidth: 520, style: 'display:block!important;width:100%!important;text-align:center!important' },
  ]).replaceAll('"', '&quot;');
  const texture = image('pattern.png');
  return '<div data-mail-rules="' + rules + '"><table width="100%" cellpadding="0" cellspacing="0">' +
    '<tr><td background="' + texture + '"><table width="100%"><tr>' +
    '<td data-mail-class="stack" style="padding:12px"><img alt="Northline" width="148" src="' + image('banner.png') + '"></td>' +
    '<td data-mail-class="stack" align="right" style="padding:12px;color:white">开放日 · 路线图</td></tr></table></td></tr>' +
    '<tr><td align="center" style="padding:32px 18px"><strong>海岸观测记录</strong><p>灯塔观测点的潮位记录已更新。</p></td></tr>' +
    '<tr><td style="background-image:url(&quot;' + texture + '&quot;);padding:20px;text-align:center;color:white">' +
    '北岸观测小组</td></tr></table></div>';
}

export async function verifyMailTemplates(ui) {
  const cases = [['季度设计评审', '山径观测站开放日', 'banner'], ['项目通知 2', '纸艺工作坊', 'card'],
    ['项目通知 3', '海岸观测记录', 'notice']];
  for (const [row, title, shot] of cases) {
    await ui.tap(row + ',', { contains: true, button: true });
    await ui.find(title, { contains: true });
    if (shot === 'card') {
      const tree = await ui.xml();
      assert.match(tree, /<node\b(?=[^>]*(?:text|content-desc)="入场二维码")(?=[^>]*class="android\.widget\.Image(?:View)?")[^>]*>/);
    }
    if (shot === 'notice') {
      const bounds = node => node.bounds.match(/\d+/g).map(Number);
      const [left, , right, bottom] = bounds(await ui.find('Northline'));
      const [navLeft, navTop, navRight] = bounds(await ui.find('开放日 · 路线图'));
      assert.ok(navTop >= bottom, 'Mobile navigation should be below the logo');
      assert.ok(Math.abs((left + right) - (navLeft + navRight)) <= 8, 'Logo and navigation should be centered');
    }
    await ui.snap(shot);
    await ui.back();
  }
}
