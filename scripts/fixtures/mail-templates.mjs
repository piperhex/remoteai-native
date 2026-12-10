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
  return { banner, card };
}

export async function verifyMailTemplates(ui) {
  for (const [row, title, shot] of [['季度设计评审', '山径观测站开放日', 'banner'], ['项目通知 2', '纸艺工作坊', 'card']]) {
    await ui.tap(row + ',', { contains: true, button: true });
    await ui.find(title, { contains: true });
    if (shot === 'card') {
      const tree = await ui.xml();
      assert.match(tree, /<node\b(?=[^>]*(?:text|content-desc)="入场二维码")(?=[^>]*class="android\.widget\.Image(?:View)?")[^>]*>/);
    }
    await ui.snap(shot);
    await ui.back();
  }
}
