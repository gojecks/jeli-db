/** @jeli/db/dist/services/users: pass a request function such as db.api */
declare class UserService {
    constructor(fetchApi: UserService.FetchApi);
    password: UserService.PasswordService;
    add(info: Record<string, any>, withClient?: any): Promise<UserService.AddUserEvent>;
    remove(ref: any, withClient?: any): Promise<any>;
    update(data: Record<string, any>, withClient?: any): Promise<any>;
    isExists(data: Record<string, any>, withClient?: any): Promise<any>;
    authorize(data: Record<string, any>, withClient?: any): Promise<UserService.AuthorizeEvent>;
    reAuthorize(data: Record<string, any>): Promise<any>;
    search(data: Record<string, any>, withClient?: any): Promise<any>;
    addAuthority(data: Record<string, any>): Promise<any>;
    removeAuthority(data: Record<string, any>): Promise<any>;
    createAuthorizeInstance(info: any): UserService.AuthorizeEvent;
    getOidcToken(data: Record<string, any>): Promise<any>;
}

declare namespace UserService {
    type FetchApi = (path: any, data?: any) => Promise<any>;

    interface AuthorizeEvent {
        state: string;
        message: string;
        getUserInfo(): Record<string, any>;
        getUserId(): string;
        getTokens(): any;
        getMfaSetupDueAt(): any;
        isPasswordReset(): boolean;
        isDisabled(): boolean;
    }

    interface AddUserEvent extends AuthorizeEvent {
        getLastInsertId(): any;
    }

    interface PasswordService {
        forgot(body: Record<string, any>): Promise<any>;
        resendCode(identifier: any): Promise<any>;
        validateCode(body: Record<string, any>): Promise<AuthorizeEvent>;
        validate(data: Record<string, any>): Promise<any>;
    }
}

export = UserService;
export as namespace UserService;
