import { ExamStatus, TypeActivity } from '@/generated/prisma/enums';
import { Transform, Type } from 'class-transformer';
import {
    ArrayMinSize,
    IsArray,
    IsBoolean,
    IsDate,
    IsEnum,
    IsNumber,
    IsOptional,
    IsString,
    Max,
    Min,
    ValidateNested,
} from 'class-validator';

export class ActivityFilterDto {
    @IsOptional()
    @IsNumber()
    dojoId?: number;

    @IsOptional()
    @Transform(({ value }) => value === 'true' || value === true)
    includePast?: boolean;

    @IsOptional()
    @IsDate()
    @Transform(({ value }) => (value ? new Date(value) : undefined))
    startDate?: Date;
    @IsOptional()
    @IsDate()
    @Transform(({ value }) => (value ? new Date(value) : undefined))
    endDate?: Date;

    @IsOptional()
    @IsString()
    place?: string;

    @IsOptional()
    @IsString()
    name?: string;

    @IsOptional()
    @IsBoolean()
    deleted?: boolean;
}

export class ActivityDto {
    @IsString()
    name!: string;

    @IsEnum(TypeActivity)
    type!: TypeActivity;

    @IsString()
    @IsOptional()
    description!: string;

    @IsDate()
    @Transform(({ value }) => new Date(value))
    date!: Date;

    @IsString()
    place!: string;

    @IsNumber()
    @IsOptional()
    price!: number;

    @IsNumber()
    @Min(-90)
    @Max(90)
    latitude!: number;

    @IsNumber()
    @Min(-180)
    @Max(180)
    longitude!: number;

    @IsArray()
    @ArrayMinSize(1)
    @IsNumber({}, { each: true })
    dojoIds!: number[];
}

export class MarkActivityAttendanceDto {
    @IsNumber()
    activityId!: number;

    @IsArray()
    @ArrayMinSize(1)
    @IsNumber({}, { each: true })
    userIds!: number[];
}

export class ExamStudentsDto {
    @IsNumber()
    activityId!: number;

    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => ExamDto)
    exams!: ExamDto[];
}

export class ExamDto {
    @IsNumber()
    martialArtId!: number;

    @IsNumber()
    userId!: number;

    @IsEnum(ExamStatus)
    status!: ExamStatus;
}

export class AppliedManyStudentsDto {
    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => AppliedStudentDto)
    appliedStudents!: AppliedStudentDto[];

    @IsNumber()
    activityId!: number;
}

export class AppliedStudentDto {
    @IsNumber()
    martialArtId!: number;

    @IsNumber()
    userId!: number;

    @IsOptional()
    @IsNumber()
    customRankId?: number;

    @IsOptional()
    @IsBoolean()
    exceptionMonths?: boolean;
}

export class AuthorizeAppliedDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsNumber({}, { each: true })
    ids!: number[];

    @IsOptional()
    @IsString()
    reason?: string;
}

export class ActivityImagesDto {
    @IsNumber()
    activityId!: number;

    @IsArray()
    @IsString({ each: true })
    urls!: string[];
}
