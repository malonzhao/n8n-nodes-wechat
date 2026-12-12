import crypto from 'crypto';
import WechatCrypto from '../../utils/WechatCrypto';
import { AES_KEY, wechatWeComEncrypt, wechatWeComSign } from '../helpers/wechatWeComCrypto';

/** 改动前 decrypt 的实现副本，用于比对返回值。 */
const legacyDecrypt = (text: string, encodingAESKey: string) => {
	const key = Buffer.from(encodingAESKey + '=', 'base64');
	if (key.length !== 32) throw new Error('encodingAESKey invalid');
	const iv = key.subarray(0, 16);
	const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv).setAutoPadding(false);
	const deciphered = Buffer.concat([decipher.update(text, 'base64'), decipher.final()]);
	const pad = deciphered[deciphered.length - 1];
	const content = deciphered.subarray(0, deciphered.length - pad).subarray(16);
	const length = content.subarray(0, 4).readUInt32BE(0);
	return content.subarray(4, length + 4).toString();
};

describe('回调加解密：解密消息（WechatCrypto.decryptMessage）', () => {
	it('解密独立拼装的密文并提取 receiveId', () => {
		const xml = '<xml><Content><![CDATA[你好，企业微信]]></Content></xml>';
		const encrypted = wechatWeComEncrypt(xml, 'ww123');
		expect(WechatCrypto.decryptMessage(encrypted, AES_KEY)).toEqual({
			message: xml,
			receiveId: 'ww123',
		});
	});

	it('receiveId 为空时返回空字符串', () => {
		const encrypted = wechatWeComEncrypt('plain', '');
		expect(WechatCrypto.decryptMessage(encrypted, AES_KEY)).toEqual({
			message: 'plain',
			receiveId: '',
		});
	});

	it.each([
		['42 个字符', AES_KEY.slice(0, 42), /应为 43 个字符，实际为 42 个字符/],
		['44 个字符', `${AES_KEY}=`, /应为 43 个字符，实际为 44 个字符/],
		['空字符串', '', /应为 43 个字符，实际为 0 个字符/],
		['含非法字符', `${AES_KEY.slice(0, 42)}-`, /只能包含字母、数字、\+ 与 \//],
	])('aesKey %s 时报错说明密钥无效', (_, aesKey, message) => {
		expect(() => WechatCrypto.decryptMessage(wechatWeComEncrypt('x', 'ww1'), aesKey)).toThrow(
			message,
		);
	});

	it('密钥不匹配时报错，不返回乱码', () => {
		const other = Buffer.alloc(32, 9).toString('base64').replace(/=$/, '');
		expect(() => WechatCrypto.decryptMessage(wechatWeComEncrypt('x', 'ww1'), other)).toThrow();
	});
});

describe('WechatCrypto.decrypt 向后兼容', () => {
	it.each([
		['短文本', 'a', 'wx1234567890abcdef'],
		['XML 与中文', '<xml><Content><![CDATA[公众号消息]]></Content></xml>', 'wxappid'],
		['恰好 32 字节边界', 'x'.repeat(32 - 16 - 4 - 6), 'wxabcd'],
		['长文本', 'y'.repeat(5000), 'wxlong'],
	])('%s：返回值与改动前一致且只返回 message', (_, message, appId) => {
		const encrypted = wechatWeComEncrypt(message, appId);
		const result = WechatCrypto.decrypt(encrypted, AES_KEY);
		expect(result).toBe(legacyDecrypt(encrypted, AES_KEY));
		expect(result).toBe(message);
	});

	it('密钥带首尾空格时仍按原有宽松规则解密，decryptMessage 则拒绝', () => {
		const encrypted = wechatWeComEncrypt('<xml>ok</xml>', 'wxappid');
		const padded = ` ${AES_KEY} `;
		expect(WechatCrypto.decrypt(encrypted, padded)).toBe(legacyDecrypt(encrypted, padded));
		expect(WechatCrypto.decrypt(encrypted, padded)).toBe('<xml>ok</xml>');
		expect(() => WechatCrypto.decryptMessage(encrypted, padded)).toThrow(
			/「消息加解密密钥\(EncodingAESKey\)」无效/,
		);
	});

	it('与现有 encrypt 往返一致', () => {
		const encrypted = WechatCrypto.encrypt('<xml>ok</xml>', AES_KEY, 'wxappid');
		expect(WechatCrypto.decrypt(encrypted, AES_KEY)).toBe('<xml>ok</xml>');
		expect(WechatCrypto.decryptMessage(encrypted, AES_KEY).receiveId).toBe('wxappid');
	});
});

describe('回调加解密：校验签名（WechatCrypto.checkSignature）', () => {
	const args = ['QDG6eK', '1409659813', '1372623149', 'ENCRYPTED'] as const;
	const valid = wechatWeComSign(...args);

	it('签名正确时返回 true', () => {
		expect(WechatCrypto.checkSignature(valid, ...args)).toBe(true);
	});

	it('不带 encrypt 时按公众号的三参数签名校验', () => {
		const plain = wechatWeComSign('QDG6eK', '1409659813', '1372623149', '');
		expect(WechatCrypto.checkSignature(plain, 'QDG6eK', '1409659813', '1372623149')).toBe(true);
	});

	it('签名错误但长度相同时返回 false', () => {
		const wrong = (valid[0] === 'a' ? 'b' : 'a') + valid.slice(1);
		expect(WechatCrypto.checkSignature(wrong, ...args)).toBe(false);
	});

	it.each([
		['长度更短', valid.slice(0, -1)],
		['长度更长', `${valid}0`],
		['空字符串', ''],
	])('签名%s时返回 false', (_label, signature) => {
		expect(WechatCrypto.checkSignature(signature, ...args)).toBe(false);
	});

	it('signature 为 undefined 时返回 false，不抛错', () => {
		expect(WechatCrypto.checkSignature(undefined as unknown as string, ...args)).toBe(false);
	});
});
