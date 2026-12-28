from django.http import HttpResponseRedirect
from django.urls import reverse
from django.views import generic


class IndexView(generic.ListView):
    template_name = "polls/index.html"


class DetailView(generic.DetailView):
    template_name = "polls/detail.html"


class ResultsView(generic.DetailView):
    template_name = "polls/results.html"


def vote(request, question_id):
    return HttpResponseRedirect(reverse("polls:results", args=(question_id,)))
