// 假的 dsh：测试桥的时候用，输出两行 JSON 事件（思考 + 回答）。
const prompt = process.argv.slice(2).join(' ');
if (process.argv.includes('--json')) {
  process.stdout.write(
    JSON.stringify({ type: 'reasoning.delta', text: '先看对方说了什么。' }) + '\n',
  );
  process.stdout.write(
    JSON.stringify({ type: 'message.final', text: '收到：' + prompt.slice(-20) }) + '\n',
  );
} else {
  process.stdout.write('收到：' + prompt.slice(-20));
}
