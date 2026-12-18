import logging

from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe

logger = logging.getLogger(__name__)


def not_found(request, exception):
    return JsonResponse({"detail": "Ресурс не найден."}, status=404)


def server_error(request):
    return JsonResponse({"detail": "Не удалось выполнить запрос."}, status=500)


def csrf_failure(request, reason=""):
    return JsonResponse({"detail": "Проверка CSRF не пройдена."}, status=403)


@never_cache
@require_safe
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        logger.warning("PostgreSQL health check failed")
        return JsonResponse({"status": "unavailable"}, status=503)

    return JsonResponse({"status": "ok"})
