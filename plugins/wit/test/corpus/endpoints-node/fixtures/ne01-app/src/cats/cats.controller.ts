import { All, Body, Controller, Get, Head, Header, Options, Param, Post, Put } from '@nestjs/common';

class CreateCatDto {
  name!: string;
}

@Controller({ path: 'cats' })
export class CatsController {
  @Get(['all', 'list'])
  list() {
    return [];
  }

  @Get('breeds/:breed')
  byBreed(@Param('breed') breed: string) {
    return { breed };
  }

  @Post()
  @Header('Cache-Control', 'none')
  create(@Body() cat: CreateCatDto) {
    return cat;
  }

  @Put(':id')
  replace(@Param('id') id: string, @Body() cat: CreateCatDto) {
    return { id, ...cat };
  }

  @All('legacy/*')
  legacy() {
    return 'gone';
  }

  @Head(':id')
  exists() {}

  @Options()
  options() {}
}
