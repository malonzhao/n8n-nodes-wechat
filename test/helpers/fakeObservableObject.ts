import { IDataObject } from 'n8n-workflow';

/** 伪造 ObservableObject 的构造选项，与 n8n-workflow 的 IObservableObject 选项一致。 */
export interface FakeObservableOptions {
	ignoreEmptyOnFirstChild?: boolean;
}

/** 仿照 n8n-workflow 的 ObservableObject.create：加载时深度包装已有子对象，赋值或删除时把父对象或自身标记为已修改。 */
export const createObservableObject = (
	target: IDataObject,
	parent?: IDataObject,
	option?: FakeObservableOptions,
	depth = 0,
): IDataObject => {
	for (const key of Object.keys(target)) {
		const value = target[key];
		if (typeof value === 'object' && value !== null) {
			target[key] = createObservableObject(
				value as IDataObject,
				parent ?? target,
				option,
				depth + 1,
			);
		}
	}
	Object.defineProperty(target, '__dataChanged', { value: false, writable: true });
	const markChanged = (self: IDataObject) => {
		(parent ?? self).__dataChanged = true;
	};
	return new Proxy(target, {
		deleteProperty(self, name) {
			markChanged(self);
			return Reflect.deleteProperty(self, name);
		},
		set(self, name, value) {
			const ignored =
				parent === undefined &&
				option?.ignoreEmptyOnFirstChild === true &&
				depth === 0 &&
				self[name.toString()] === undefined &&
				typeof value === 'object' &&
				value !== null &&
				Object.keys(value as object).length === 0;
			if (!ignored) markChanged(self);
			return Reflect.set(self, name, value);
		},
	});
};

/** 读取伪造 ObservableObject 的修改标记。 */
export const isDataChanged = (data: IDataObject): boolean => data.__dataChanged === true;

/** 清除伪造 ObservableObject 的修改标记，模拟 n8n 保存静态数据之后的状态。 */
export const resetDataChanged = (data: IDataObject): void => {
	data.__dataChanged = false;
};
