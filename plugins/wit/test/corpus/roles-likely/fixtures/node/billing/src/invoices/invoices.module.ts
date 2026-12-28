import { Module } from "@nestjs/common";
import { InvoicesService } from "./application/invoices.service";
import { IssueInvoiceService } from "./application/issue-invoice.service";
import { InvoicesController } from "./invoices.controller";

@Module({ controllers: [InvoicesController], providers: [IssueInvoiceService, InvoicesService] })
export class InvoicesModule {}
