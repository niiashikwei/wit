import { Body, Controller, Param, Post } from "@nestjs/common";
import { InvoicesService } from "./application/invoices.service";
import { IssueInvoiceService } from "./application/issue-invoice.service";
import { CreateInvoiceDto } from "./dto/create-invoice.dto";

@Controller("invoices")
export class InvoicesController {
  constructor(
    private readonly issue: IssueInvoiceService,
    private readonly invoices: InvoicesService,
  ) {}

  @Post()
  create(@Body() dto: CreateInvoiceDto) {
    return this.issue.issue(dto.id, dto.net, dto.country);
  }

  @Post(":id/paid")
  paid(@Param("id") id: string) {
    return this.invoices.markPaid(id);
  }
}
