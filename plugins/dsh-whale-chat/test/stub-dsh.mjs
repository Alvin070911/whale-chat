// 假的 dsh：模拟"带 markdown + 空行分段"的回复，用来测桥的后处理。
const prompt = process.argv.slice(2).join(' ');
if (process.argv.includes('--json')) {
  process.stdout.write(
    JSON.stringify({ type: 'reasoning.delta', text: '先看对方说了什么。' }) + '\n',
  );
  process.stdout.write(
    JSON.stringify({
      type: 'message.final',
      text: '**收到**：今天有点累\n\n行吧，那就早点睡',
    }) + '\n',
  );
} else {
  process.stdout.write('收到：今天有点累');
}
