export class DtoBaseResponse {
    message!: string;
    success!: boolean;
    data!: any;
}

export interface ApiResponse<T = unknown> {
    success: boolean;
    message: string;
    data: T;
}

export const ok = <T>(data: T, message = ''): ApiResponse<T> => ({
    success: true,
    message,
    data,
});

export const fail = <T>(
    message: string,
    data: T = null as T,
): ApiResponse<T> => ({
    success: false,
    message,
    data,
});
