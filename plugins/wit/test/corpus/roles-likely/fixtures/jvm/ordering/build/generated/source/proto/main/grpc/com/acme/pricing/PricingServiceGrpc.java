package com.acme.pricing;

import static io.grpc.MethodDescriptor.generateFullMethodName;

/**
 */
@javax.annotation.Generated(
    value = "by gRPC proto compiler (version 1.62.2)",
    comments = "Source: pricing.proto")
@io.grpc.stub.annotations.GrpcGenerated
public final class PricingServiceGrpc {

  private PricingServiceGrpc() {}

  public static final java.lang.String SERVICE_NAME = "pricing.PricingService";

  public static abstract class PricingServiceImplBase implements io.grpc.BindableService {
    public void quote(com.acme.pricing.QuoteRequest request, io.grpc.stub.StreamObserver<com.acme.pricing.QuoteReply> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getQuoteMethod(), responseObserver);
    }
  }

  public static final class PricingServiceStub extends io.grpc.stub.AbstractAsyncStub<PricingServiceStub> {
    private PricingServiceStub(io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      super(channel, callOptions);
    }
  }
}
