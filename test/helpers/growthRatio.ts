/** 大规模输入相对基准输入的放大倍数。 */
export const SCALE_FACTOR = 4;

/** 判定为线性的耗时比上限，取线性约 4 与平方级约 16 的几何中值。 */
export const MAX_LINEAR_RATIO = 8;

/** 单次采样的最短目标耗时（毫秒），不足时重复执行以压低计时噪声。 */
const MIN_SAMPLE_MS = 10;

/** 每次测量中交替采样的轮数，每种规模取其中最短的一次。 */
const ROUNDS = 5;

/** 比值超过上限时重新测量的最多次数。 */
const ATTEMPTS = 3;

/** 当前进程累计占用的 CPU 时间（毫秒），不含被其他进程抢占的时间。 */
const cpuMs = (): number => {
	const { user, system } = process.cpuUsage();
	return (user + system) / 1000;
};

/** 连续执行 run 指定次数占用的 CPU 时间（毫秒）。 */
const sample = (run: () => void, repeats: number): number => {
	const started = cpuMs();
	for (let i = 0; i < repeats; i++) run();
	return cpuMs() - started;
};

/** 交替测量一次基准与放大规模的最短耗时，返回两者之比。 */
const measureOnce = (small: () => void, large: () => void, repeats: number): number => {
	let smallest = Infinity;
	let largest = Infinity;
	for (let round = 0; round < ROUNDS; round++) {
		smallest = Math.min(smallest, sample(small, repeats));
		largest = Math.min(largest, sample(large, repeats));
	}
	return largest / smallest;
};

/** 返回放大规模与基准的耗时比，超过上限时重测，取各次中最小的比值。 */
export const growthRatio = (small: () => void, large: () => void): number => {
	small();
	large();
	let repeats = 1;
	while (sample(small, repeats) < MIN_SAMPLE_MS) repeats *= 2;
	let best = Infinity;
	for (let attempt = 0; attempt < ATTEMPTS && best >= MAX_LINEAR_RATIO; attempt++) {
		best = Math.min(best, measureOnce(small, large, repeats));
	}
	return best;
};
