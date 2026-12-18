import type { Thread } from '../conversation/types';

const names = ['界面设计', '数据同步', '文档中心', '移动客户端', '工作台', '团队协作'];
const titles = ['优化项目列表加载', '整理本周需求', '检查深色主题', '验证离线缓存', '更新交互说明'];
export const projectFixtureThreads: Thread[] = Array.from({ length: 1500 }, (_, index) => {
  const project = index < 1000 ? 0 : Math.floor((index - 1000) / 5) + 1;
  return { id: 'project-' + index, name: titles[index % 5] + ' · ' + String(index).padStart(4, '0'),
    cwd: '/projects/' + (names[project] ?? '项目 ' + String(project).padStart(3, '0')), preview: '',
    updatedAt: 1790000000 - index };
});
