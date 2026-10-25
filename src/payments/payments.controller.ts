import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    ParseIntPipe,
    Post,
    Put,
    Query,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PaymentDto, PaymentFilterDto, PaymentMethodDto } from './payments.dto';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/guards/roles/roles.decorator';

@Controller('payments')
export class PaymentsController {
    constructor(private readonly paymentsService: PaymentsService) {}

    //Mensualidades
    @Get('/monthly')
    getMonthlyPayment(@CurrentUser() user, @Query('dojoId') dojoId: string) {
        return this.paymentsService.getMonthlyPayment(user, dojoId);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Post('/monthly')
    createMonthlyPayment(
        @CurrentUser() user,
        @Body() data: { amount: number; description?: string },
    ) {
        return this.paymentsService.createMonthlyPayment(user, data);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Put('/monthly/:id')
    updateMonthlyPayment(
        @CurrentUser() user,
        @Param('id', ParseIntPipe) id: number,
        @Body() data: { amount: number; description?: string },
    ) {
        return this.paymentsService.updateMonthlyPayment(user, id, data);
    }

    // Métodos de pago
    @Get('/methods')
    getPaymentMethods(@CurrentUser() user, @Query('dojoId') dojoId: string) {
        return this.paymentsService.getPaymentMethods(user, dojoId);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Post('/methods')
    createPaymentMethod(@CurrentUser() user, @Body() data: PaymentMethodDto) {
        return this.paymentsService.createPaymentMethod(user, data);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Put('/methods/:id')
    updatePaymentMethod(
        @CurrentUser() user,
        @Param('id', ParseIntPipe) id: number,
        @Body() data: PaymentMethodDto,
    ) {
        return this.paymentsService.updatePaymentMethod(user, id, data);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Delete('/methods/:id')
    deletePaymentMethod(
        @CurrentUser() user,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.paymentsService.deletePaymentMethod(user, id);
    }

    // Pagos
    @Post('/search')
    getPayments(@CurrentUser() user, @Body() filters?: PaymentFilterDto) {
        return this.paymentsService.getPayments(user, filters);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Post()
    createPayment(@CurrentUser() user, @Body() data: PaymentDto) {
        return this.paymentsService.createPayment(user, data);
    }

    @Roles('Líder Instructor', 'Administrador')
    @Put('/:id')
    updatePayment(
        @CurrentUser() user,
        @Param('id', ParseIntPipe) id: number,
        @Body() data: PaymentDto,
    ) {
        return this.paymentsService.updatePayment(user, id, data);
    }
}
