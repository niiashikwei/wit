from django import forms
from django.contrib import admin

from .models import Category, Product, ProductImage


class ProductForm(forms.ModelForm):
    title = forms.CharField(max_length=200)
    price = forms.DecimalField(max_digits=10, decimal_places=2)
    notes = forms.CharField(widget=forms.Textarea, required=False)

    class Meta:
        model = Product
        fields = ["category", "title", "price", "status"]


class ProductImageInline(admin.TabularInline):
    model = ProductImage
    extra = 1


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    form = ProductForm
    list_display = ("title", "category", "price", "status")
    list_filter = ("status", "category")
    search_fields = ("title", "sku")
    inlines = [ProductImageInline]


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    prepopulated_fields = {"slug": ("name",)}
