import {
	IAdditionalCredentialOptions,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeCredentialsDetails,
	DeclarativeRestApiSettings,
	ICredentialDataDecryptedObject,
} from 'n8n-workflow';
import HttpRequestOptions = DeclarativeRestApiSettings.HttpRequestOptions;

type Context = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

export default class HttpRequest {
	private readonly baseOptions: HttpRequestOptions;
	private credentialsType: string = '';
	constructor(baseOptions = {}) {
		this.baseOptions = baseOptions;
	}

	static create(baseOptions?: HttpRequestOptions, credentialsType?: string): HttpRequest {
		const instance = new HttpRequest(baseOptions);
		if (credentialsType) instance.credentialsType = credentialsType;
		return instance;
	}

	async preAuthentication(
		ctx: Context,
		cred: ICredentialDataDecryptedObject,
		options: IHttpRequestOptions,
	) {
		const credType = this.credentialsType;
		const reqOptions = { ...this.baseOptions, ...options } as IHttpRequestOptions;
		const { id, name } = ctx.getNode()?.credentials?.[credType] as INodeCredentialsDetails;
		const credentialsDecrypted = { id, name, type: credType, data: { ...cred, sessionToken: '' } };
		return await ctx.helpers.httpRequestWithAuthentication.call(ctx, credType, reqOptions, {
			credentialsDecrypted,
		} as IAdditionalCredentialOptions);
	}

	async request(ctx: Context, reqOptions = {} as HttpRequestOptions) {
		const options = {
			...this.baseOptions,
			...reqOptions,
			headers: { ...this.baseOptions.headers, ...reqOptions.headers },
		} as IHttpRequestOptions;
		if (this.credentialsType) {
			return await ctx.helpers.httpRequestWithAuthentication.call(
				ctx,
				this.credentialsType,
				options,
			);
		} else {
			return await ctx.helpers.httpRequest.call(ctx, options);
		}
	}
}
