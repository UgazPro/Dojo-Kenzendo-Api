import { plainToInstance, Transform, Type } from "class-transformer";
import { ArrayMinSize, IsArray, IsDate, IsNumber, IsOptional, IsString, ValidateNested } from "class-validator";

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
    @IsString()
    password!: string;
}


export class CreateUserPayloadDTO {
    @Transform(({ value }) => {
        const parsedValue = typeof value === 'string'
            ? JSON.parse(value)
            : value;

        return plainToInstance(CreateUsersDTO, parsedValue);
    })
    @ValidateNested()
    @Type(() => CreateUsersDTO)
    userData!: CreateUsersDTO;
}

export class UpdateUserPayloadDTO {
    @Transform(({ value }) => {
        const parsedValue = typeof value === 'string'
            ? JSON.parse(value)
            : value;

        return plainToInstance(UpdateUserDTO, parsedValue);
    })
    @ValidateNested()
    @Type(() => UpdateUserDTO)
    userData!: UpdateUserDTO;
}


export interface UserRoleInToken {
    userId: number;
    rolId: number;
    rol: Rol;
}

export interface UserTokenDecode {
    id: number;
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
    createdAt: Date;
    enrollmentDate: Date;
    roles: UserRoleInToken[];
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

export interface Rol {
    id: number;
    rol: string;
}
