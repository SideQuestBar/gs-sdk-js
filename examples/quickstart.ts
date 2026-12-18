// bun run examples/quickstart.ts
// With a test token in the environment this shows a whole round trip;
// without one, it shows that nothing breaks.
import { formatScore, SideQuest } from '../src/index';

const sq = new SideQuest({
  onError: (error) => console.warn(`SideQuest: ${error.code}: ${error.message}`),
});

console.log(sq.available ? `On a station as ${sq.playerName ?? 'a guest'}` : 'Not on a station');

const me = await sq.me();
if (me.ok) console.log(`Game: ${me.data.game.title}${me.data.testMode ? ' (test mode)' : ''}`);

const boards = await sq.leaderboards();
const board = boards.ok ? boards.data[0] : undefined;
if (board) {
  const score = await sq.submitScore(1200, { leaderboard: board.id, metadata: { demo: true } });
  if (score.ok) console.log('Rank:', score.data.rank, 'stored:', score.data.stored);

  const page = await sq.leaderboard({ leaderboard: board.id, limit: 5 });
  if (page.ok)
    for (const entry of page.data.entries)
      console.log(`#${entry.rank} ${entry.name} ${formatScore(entry.score, board)}`);
}

const achievements = await sq.achievements();
if (achievements.ok)
  for (const a of achievements.data)
    console.log(`${a.unlocked ? '✔' : '·'} ${a.name}${a.goal ? ` (${a.progress}/${a.goal})` : ''}`);
