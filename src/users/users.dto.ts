import { plainToInstance, Transform, Type } from 'class-transformer';
import {
    ArrayMinSize,
    IsArray,
    IsDate,
    IsNumber,
    IsOptional,
    IsString,
    IsStrongPassword,
    MinLength,
    ValidateNested,
} from 'class-validator';
import { TokenRole } from '@/common/auth/roles';

const toArray = ({ value }: { value: unknown }) => {
    if (typeof value === 'string') return JSON.parse(value);
    return value;
};

export class UpdateUserDTO {
    @IsString()
    identification!: string;
    @IsString()
    name!: string;
    @IsString()
    lastName!: string;
    @IsString()
    email!: string;
    @IsString()
    sex!: string;
    @IsString()
    username!: string;
    @IsString()
    address!: string;
    @IsString()
    phone!: string;
    @Transform(({ value }) => new Date(value))
    @IsDate()
    birthday!: Date;
    @IsOptional()
    @Transform(toArray)
    @IsArray({ message: 'Debe ser un arreglo' })
    @IsNumber({}, { each: true })
    rolIds?: number[];
    @IsOptional()
    @Transform(toArray)
    @IsArray({ message: 'Debe ser un arreglo' })
    @ValidateNested({ each: true })
    @Type(() => MartialArtRank)
    martialArtRank?: MartialArtRank[];
    @IsOptional()
    @IsString()
    @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
    password?: string;
}
export class CreateUsersDTO extends UpdateUserDTO {
    @IsNumber()
    dojoId!: number;
    @Transform(toArray)
    @IsArray({ message: 'Debe ser un arreglo' })
    @ArrayMinSize(1, { message: 'Debe asignar al menos un rol' })
    @IsNumber({}, { each: true })
    rolIds: number[] = [];
    @Transform(({ value }) => new Date(value))
    @IsDate()
    enrollmentDate!: Date;
    @Transform(toArray)
    @IsArray({ message: 'Debe ser un arreglo' })
    @ArrayMinSize(1, { message: 'Debe asignar al menos un rango' })
    @ValidateNested({ each: true })
    @Type(() => MartialArtRank)
    martialArtRank: MartialArtRank[] = [];
}

export class MartialArtRank {
    @Type(() => Number)
    @IsNumber()
    martialArtId!: number;
    @Type(() => Number)
    @IsNumber()
    rankId!: number;
}

export class UserPassword {
    @IsString()
    oldPassword!: string;
    @IsStrongPassword(
        {
            minLength: 8,
            minLowercase: 1,
            minUppercase: 1,
            minNumbers: 1,
            minSymbols: 0,
        },
        {
            message:
                'La contraseña debe tener al menos 8 caracteres, una mayúscula, una minúscula y un número',
        },
    )
    password!: string;
}

export class CreateUserPayloadDTO {
    @Transform(({ value }) => {
        const parsedValue =
            typeof value === 'string' ? JSON.parse(value) : value;

        return plainToInstance(CreateUsersDTO, parsedValue);
    })
    @ValidateNested()
    @Type(() => CreateUsersDTO)
    userData!: CreateUsersDTO;
}

export class UpdateUserPayloadDTO {
    @Transform(({ value }) => {
        const parsedValue =
            typeof value === 'string' ? JSON.parse(value) : value;

        return plainToInstance(UpdateUserDTO, parsedValue);
    })
    @ValidateNested()
    @Type(() => UpdateUserDTO)
    userData!: UpdateUserDTO;
}

export interface UserTokenDecode {
    id: number;
    sub?: number;
    identification: string;
    name: string;
    lastName: string;
    email: string;
    username: string;
    address: string;
    phone: string;
    sex: string;
    dojoId: number;
    birthday: Date;
    profileImg: string;
    active: boolean;
    deleted: boolean;
    tokenVersion?: number;
    mustChangePassword?: boolean;
    createdAt: Date;
    enrollmentDate: Date;
    roles: TokenRole[];
    dojo: Dojo;
    iat: number;
    exp: number;
}

export interface Dojo {
    id: number;
    dojo: string;
    phone: string;
    description: string;
    address: string;
    logo: string;
    latitude: number;
    longitude: number;
    code: string;
    createdAt: Date;
}
