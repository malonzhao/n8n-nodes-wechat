import { IDataObject } from 'n8n-workflow';
import { isPlainObject, pruneEmpty } from '../../../../utils/WechatExecutor';

/** 返回带二级菜单的一级菜单只保留 name 与 sub_button 后的菜单列表，没有二级菜单的一级菜单原样保留。 */
export const collapseParentButtons = (buttons: unknown): unknown => {
	if (!Array.isArray(buttons)) return buttons;
	return buttons.map((button) =>
		isPlainObject(button) && Array.isArray(button.sub_button) && button.sub_button.length
			? (pruneEmpty({ name: button.name, sub_button: button.sub_button }) as IDataObject)
			: button,
	);
};
