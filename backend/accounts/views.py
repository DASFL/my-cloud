import logging

from django.contrib.auth import authenticate, login, logout
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.authentication import SessionAuthentication
from rest_framework.generics import CreateAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import LoginSerializer, RegistrationSerializer, SessionUserSerializer

logger = logging.getLogger(__name__)


@method_decorator(never_cache, name="dispatch")
class CsrfCookieView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    renderer_classes = [JSONRenderer]
    http_method_names = ["get", "head"]

    def get(self, request):
        return Response({"csrf_token": get_token(request)})


@method_decorator(csrf_protect, name="dispatch")
class RegistrationView(CreateAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    renderer_classes = [JSONRenderer]
    serializer_class = RegistrationSerializer

    def perform_create(self, serializer):
        user = serializer.save()
        logger.info("event=auth.register user_id=%s", user.pk)


@method_decorator([never_cache, csrf_protect], name="dispatch")
class LoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    renderer_classes = [JSONRenderer]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(request, **serializer.validated_data)
        if user is None:
            logger.warning("event=auth.login_rejected")
            return Response(
                {"detail": "Неверный логин или пароль."}, status=status.HTTP_403_FORBIDDEN
            )

        login(request, user)
        logger.info("event=auth.login user_id=%s", user.pk)
        return Response(SessionUserSerializer(user).data)


@method_decorator(never_cache, name="dispatch")
class CurrentUserView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]
    renderer_classes = [JSONRenderer]

    def get(self, request):
        return Response(SessionUserSerializer(request.user).data)


@method_decorator([never_cache, csrf_protect], name="dispatch")
class LogoutView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]
    renderer_classes = [JSONRenderer]

    def post(self, request):
        user_id = request.user.pk
        logout(request)
        logger.info("event=auth.logout user_id=%s", user_id)
        return Response({"detail": "Вы вышли из аккаунта."})
