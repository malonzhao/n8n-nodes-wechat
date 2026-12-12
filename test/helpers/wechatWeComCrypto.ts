import crypto from 'crypto';

/** 测试用的固定 EncodingAESKey，由 32 字节密钥的 base64 去掉末尾 = 得到。 */
export const AES_KEY = Buffer.alloc(32, 7).toString('base64').replace(/=$/, '');

/** 按企业微信方案独立拼装密文：random(16) + msgLen(4) + msg + receiveid，PKCS#7 32 字节填充。 */
export const wechatWeComEncrypt = (message: string, receiveId: string, aesKey = AES_KEY) => {
	const key = Buffer.from(aesKey + '=', 'base64');
	const msg = Buffer.from(message);
	const length = Buffer.alloc(4);
	length.writeUInt32BE(msg.length, 0);
	const raw = Buffer.concat([crypto.randomBytes(16), length, msg, Buffer.from(receiveId)]);
	const pad = 32 - (raw.length % 32);
	const padded = Buffer.concat([raw, Buffer.alloc(pad, pad)]);
	const cipher = crypto
		.createCipheriv('aes-256-cbc', key, key.subarray(0, 16))
		.setAutoPadding(false);
	return Buffer.concat([cipher.update(padded), cipher.final()]).toString('base64');
};

/** 按企业微信方案独立解密，返回消息与 receiveid。 */
export const wechatWeComDecrypt = (text: string, aesKey = AES_KEY) => {
	const key = Buffer.from(aesKey + '=', 'base64');
	const decipher = crypto
		.createDecipheriv('aes-256-cbc', key, key.subarray(0, 16))
		.setAutoPadding(false);
	const plain = Buffer.concat([decipher.update(text, 'base64'), decipher.final()]);
	const body = plain.subarray(16, plain.length - plain[plain.length - 1]);
	const length = body.readUInt32BE(0);
	return {
		message: body.subarray(4, 4 + length).toString(),
		receiveId: body.subarray(4 + length).toString(),
	};
};

/** 企业微信回调签名：sha1(sort([token, timestamp, nonce, encrypt]).join(''))。 */
export const wechatWeComSign = (token: string, timestamp: string, nonce: string, encrypt: string) =>
	crypto
		.createHash('sha1')
		.update([token, timestamp, nonce, encrypt].sort().join(''))
		.digest('hex');

/** 公众号三参数签名：sha1(sort([token, timestamp, nonce]).join(''))。 */
export const officialSign = (token: string, timestamp: string, nonce: string) =>
	crypto.createHash('sha1').update([token, timestamp, nonce].sort().join('')).digest('hex');
