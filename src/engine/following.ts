/** Runs something that takes long and tells how it goes: gives its news as they come and, at the end, its result. */
export async function* following<News, Result>(
  work: (tell: (news: News) => void) => Promise<Result>,
): AsyncGenerator<News, Result> {
  const waiting: News[] = [];
  let ended = false;
  let wake = () => {};
  const done = work((news) => {
    waiting.push(news);
    wake();
  }).finally(() => {
    ended = true;
    wake();
  });
  done.catch(() => {}); // it is thrown below, once the news are over
  while (true) {
    while (waiting.length) yield waiting.shift()!;
    if (ended) return await done;
    await new Promise<void>((resolve) => wake = resolve);
  }
}
