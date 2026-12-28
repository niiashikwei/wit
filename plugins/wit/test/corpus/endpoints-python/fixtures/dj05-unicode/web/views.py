from django.http import HttpResponse


def home(request):
    return HttpResponse("home")


def robots(request):
    return HttpResponse("User-agent: *\nDisallow: /admin/\n", content_type="text/plain")


def sitemap(request):
    return HttpResponse("<urlset/>", content_type="application/xml")


def cafe(request):
    return HttpResponse("☕")


def emoji(request):
    return HttpResponse("😀")


def not_found(request, exception):
    return HttpResponse(status=404)
